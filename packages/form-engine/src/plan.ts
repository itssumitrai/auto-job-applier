import { type CanonicalKey, classifyField } from "./classify.ts";
import { matchBoolean, matchDecline, matchOption } from "./options.ts";
import { type FillContext, type RawValue, resolveFromProfile } from "./resolve.ts";
import type { FieldValue, FormField, FormSnapshot } from "./types.ts";

/** One action for the extension: set a value, or attach a stored document to a file input. */
export interface Fill {
  fieldId: string;
  frameId: number;
  label: string;
  value: FieldValue;
  documentId?: string;
  source: "profile" | "answer" | "document" | "eeo";
  key?: CanonicalKey;
  answerId?: string;
}

/** A field the planner could not fill; the LLM resolves it with the user. */
export interface Unresolved {
  fieldId: string;
  frameId: number;
  label: string;
  type: FormField["type"];
  required: boolean;
  options: string[];
  reason: string;
  /** Saved answers to similarly worded questions, for the LLM to judge. */
  suggestions: { answerId: string; question: string; answer: unknown; score: number }[];
}

export interface AnswerLookup {
  exact?: { id: string; answer: unknown };
  similar: { id: string; question: string; answer: unknown; score: number }[];
}

/** Looks up the answer bank (exact + similar). Supplied by the Hub so this package stays free of I/O. */
export type FindAnswer = (question: string) => AnswerLookup;

export interface AutofillPlan {
  fills: Fill[];
  unresolved: Unresolved[];
  /** Fields that already had a value (often pre-filled by the site from the resume); left untouched. */
  kept: { fieldId: string; label: string }[];
}

const isEmpty = (v: FieldValue) => v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);
const CHOICE_TYPES = new Set(["select", "combobox", "radio", "checkbox_group"]);

/** Turns a raw value into what this specific field accepts, or explains why it can't. */
export function toFieldValue(raw: RawValue, field: FormField): { value: FieldValue } | { reason: string } {
  if (raw.kind === "file") return field.type === "file" ? { value: null } : { reason: "Not a file field" };

  // Custom dropdowns often render their options only when opened. Type the wanted text; the extension picks the
  // option containing it, and reports the options it saw if none matches.
  if (field.type === "combobox" && field.options.length === 0) {
    if (raw.kind === "decline") return { value: "Decline" };
    if (raw.kind === "boolean") return { value: raw.value ? "Yes" : "No" };
    if (raw.kind === "list")
      return raw.value.length === 1 ? { value: raw.value[0] ?? null } : { reason: "Several values for one dropdown" };
    return { value: raw.value };
  }

  if (CHOICE_TYPES.has(field.type)) {
    const options = field.options;
    if (raw.kind === "decline") {
      const o = matchDecline(options);
      return o ? { value: o.value } : { reason: "No 'decline to answer' option" };
    }
    if (raw.kind === "boolean") {
      const o = matchBoolean(raw.value, options);
      return o
        ? { value: field.type === "checkbox_group" ? [o.value] : o.value }
        : { reason: "No matching yes/no option" };
    }
    const wanted = raw.kind === "list" ? raw.value : [raw.value];
    const matched = wanted.map((v) => matchOption(v, options));
    if (matched.some((o) => o === null)) return { reason: `No option matches "${wanted.join(", ")}"` };
    const values = matched.map((o) => o?.value ?? "");
    if (field.type === "checkbox_group") return { value: values };
    return values.length === 1
      ? { value: values[0] ?? null }
      : { reason: "Field accepts one option but several apply" };
  }

  if (field.type === "checkbox") {
    return raw.kind === "boolean" ? { value: raw.value } : { reason: "Checkbox needs a yes/no answer" };
  }
  if (raw.kind === "decline") return { reason: "Free-text EEO question; ask the user" };
  if (raw.kind === "boolean") return { value: raw.value ? "Yes" : "No" };
  if (raw.kind === "list") return { value: raw.value.join(", ") };
  return { value: raw.value };
}

function answerToRaw(answer: unknown): RawValue | null {
  if (typeof answer === "boolean") return { kind: "boolean", value: answer };
  if (typeof answer === "number") return { kind: "text", value: String(answer) };
  if (typeof answer === "string") return { kind: "text", value: answer };
  if (Array.isArray(answer) && answer.every((a) => typeof a === "string")) return { kind: "list", value: answer };
  return null;
}

/**
 * Decides values for every field it can, deterministically: profile data for recognized fields, then exact matches
 * from the answer bank. Everything else is returned as `unresolved` for the LLM. Never guesses.
 */
export function planAutofill(snapshot: FormSnapshot, ctx: FillContext, findAnswer: FindAnswer): AutofillPlan {
  const plan: AutofillPlan = { fills: [], unresolved: [], kept: [] };

  for (const field of snapshot.fields) {
    if (!isEmpty(field.currentValue) && field.type !== "file") {
      plan.kept.push({ fieldId: field.id, label: field.label });
      continue;
    }
    const base = { fieldId: field.id, frameId: field.frameId, label: field.label };
    let reason = "Not recognized";

    const cls = classifyField(field);
    if (cls) {
      const resolution = resolveFromProfile(cls, field, ctx);
      if (resolution.ok) {
        if (resolution.raw.kind === "file") {
          plan.fills.push({
            ...base,
            value: null,
            documentId: resolution.raw.documentId,
            source: "document",
            key: cls.key,
          });
          continue;
        }
        const mapped = toFieldValue(resolution.raw, field);
        if ("value" in mapped) {
          const source = cls.key.startsWith("eeo_") ? "eeo" : "profile";
          plan.fills.push({ ...base, value: mapped.value, source, key: cls.key });
          continue;
        }
        reason = mapped.reason;
      } else {
        reason = resolution.reason;
      }
    }

    // Profile couldn't answer it: try the answer bank.
    const lookup = findAnswer(field.label);
    if (lookup.exact) {
      const raw = answerToRaw(lookup.exact.answer);
      const mapped = raw ? toFieldValue(raw, field) : { reason: "Saved answer has an unsupported shape" };
      if ("value" in mapped) {
        plan.fills.push({ ...base, value: mapped.value, source: "answer", answerId: lookup.exact.id });
        continue;
      }
      reason = `Saved answer doesn't fit: ${mapped.reason}`;
    } else if (!cls) {
      reason = "No saved answer";
    }

    plan.unresolved.push({
      ...base,
      type: field.type,
      required: field.required,
      options: field.options.map((o) => o.label),
      reason,
      suggestions: lookup.similar.map(({ id, question, answer, score }) => ({ answerId: id, question, answer, score })),
    });
  }
  return plan;
}
