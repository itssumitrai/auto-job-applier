import type { Blocker, FieldType, FieldValue, FormField, FormSnapshot, PageButton } from "@aja/form-engine";
import { commonAncestor, groupQuestion, optionLabel, resolveLabel, resolveSection } from "./labels.ts";
import { clean, deepQueryAll, isVisible } from "./walk.ts";

export const ID_ATTR = "data-aja-id";

/** What a field id points at: one control, a radio/checkbox group, or a yes/no button pair. */
export type Entry =
  | { kind: "single"; el: HTMLElement }
  | { kind: "group"; els: HTMLInputElement[]; values: string[] }
  | { kind: "buttons"; buttons: Map<string, HTMLElement> };

/** Per-frame registry so later fill/click calls find the same elements the snapshot described. */
export class Registry {
  private next = 1;
  readonly fields = new Map<string, Entry>();
  readonly buttons = new Map<string, HTMLElement>();
  /** Buttons that belong to a field (yes/no pairs), so they aren't listed as page buttons. */
  readonly claimed = new Set<Element>();

  idFor(el: Element, prefix: string): string {
    const existing = el.getAttribute(ID_ATTR);
    if (existing) return existing;
    const id = `${prefix}${this.next++}`;
    el.setAttribute(ID_ATTR, id);
    return id;
  }
}

const SKIP_INPUT_TYPES = new Set(["hidden", "submit", "button", "reset", "image", "search", "password"]);

const ATS_HOSTS: [RegExp, string][] = [
  [/greenhouse\.io$/, "greenhouse"],
  [/lever\.co$/, "lever"],
  [/ashbyhq\.com$/, "ashby"],
  [/myworkdayjobs\.com$|workday\.com$/, "workday"],
  [/smartrecruiters\.com$/, "smartrecruiters"],
  [/icims\.com$/, "icims"],
  [/linkedin\.com$/, "linkedin"],
];

export function detectAts(doc: Document): string | null {
  const host = doc.location?.hostname ?? "";
  for (const [pattern, ats] of ATS_HOSTS) if (pattern.test(host)) return ats;
  // Embedded boards on company sites.
  if (doc.querySelector("iframe[src*='greenhouse.io'], #grnhse_app")) return "greenhouse";
  return null;
}

function inputType(el: HTMLInputElement): FieldType {
  switch (el.type) {
    case "email":
    case "tel":
    case "url":
    case "number":
    case "date":
    case "file":
    case "radio":
    case "checkbox":
      return el.type;
    default:
      return el.getAttribute("role") === "combobox" ? "combobox" : "text";
  }
}

function isRequired(el: Element, label: string): boolean {
  return (el as HTMLInputElement).required || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(label);
}

function errorFor(el: Element): string | null {
  const describedBy = el.getAttribute("aria-describedby") ?? el.getAttribute("aria-errormessage");
  if (describedBy) {
    for (const id of describedBy.split(/\s+/)) {
      const node = el.ownerDocument.getElementById(id);
      if (node && /error|invalid|required/i.test(`${node.className} ${node.textContent}`) && clean(node.textContent)) {
        return clean(node.textContent);
      }
    }
  }
  if (el.getAttribute("aria-invalid") === "true") return "Invalid value";
  return null;
}

export function buttonKind(label: string, el: HTMLElement): PageButton["kind"] {
  const t = label.toLowerCase();
  if (/\b(submit|send application|apply now|^apply$|finish|complete application)\b/.test(t)) return "submit";
  if (/\b(next|continue|save and continue|save & continue|review|proceed)\b/.test(t)) return "next";
  if (/\b(back|previous)\b/.test(t)) return "back";
  if (/\b(add|another)\b/.test(t)) return "add";
  return (el as HTMLButtonElement).type === "submit" && !t ? "submit" : "other";
}

function detectBlockers(doc: Document, fieldCount: number): Blocker[] {
  const blockers: Blocker[] = [];
  const captcha = doc.querySelector(
    "iframe[src*='recaptcha/api2/bframe'], iframe[src*='hcaptcha.com'][src*='challenge'], iframe[src*='challenges.cloudflare.com'], .cf-turnstile, [data-sitekey]:not([data-size='invisible'])",
  );
  if (captcha && isVisible(captcha))
    blockers.push({ kind: "captcha", detail: "A CAPTCHA is shown; the user must solve it." });
  const password = deepQueryAll<HTMLInputElement>(doc, "input[type='password']").filter(isVisible);
  if (password.length > 0 && fieldCount <= 3) {
    const text = clean(doc.body?.textContent).toLowerCase();
    blockers.push({
      kind: /create (an )?account|sign up|register/.test(text) ? "account_required" : "login",
      detail: "The site asks the user to sign in or create an account.",
    });
  }
  return blockers;
}

function detectStep(doc: Document): FormSnapshot["step"] {
  const text = clean(doc.body?.textContent);
  const match = text.match(/\bstep (\d+) (?:of|\/) (\d+)\b/i);
  if (match) return { current: Number(match[1]), total: Number(match[2]) };
  const progress = doc.querySelector("[role='progressbar'][aria-valuenow][aria-valuemax]");
  if (progress) {
    return {
      current: Number(progress.getAttribute("aria-valuenow")),
      total: Number(progress.getAttribute("aria-valuemax")),
    };
  }
  return null;
}

/**
 * The other inputs answering the same question: same name (classic radio/checkbox groups), or sibling checkboxes
 * that share a container holding nothing but checkboxes (sites that name each checkbox after its option).
 */
function groupMembers(el: HTMLInputElement): HTMLInputElement[] {
  const root = el.getRootNode() as ParentNode;
  if (el.name) {
    const named = deepQueryAll<HTMLInputElement>(root, `input[type='${el.type}'][name="${CSS.escape(el.name)}"]`);
    if (named.length > 1 || el.type === "radio") return named;
  }
  if (el.type !== "checkbox") return [el];
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
    const controls = [...node.querySelectorAll("input:not([type='hidden']), select, textarea")];
    if (controls.length > 1) {
      const allCheckboxes = controls.every((c) => c instanceof HTMLInputElement && c.type === "checkbox");
      return allCheckboxes && commonAncestor(controls) === node ? (controls as HTMLInputElement[]) : [el];
    }
  }
  return [el];
}

/** A hidden input whose container holds exactly a "Yes" and a "No" button: map value → button. */
function yesNoButtons(el: HTMLInputElement): Map<string, HTMLElement> | null {
  if (el.type !== "checkbox" && el.type !== "radio" && el.type !== "text") return null;
  const container = el.parentElement;
  if (!container) return null;
  const buttons = [...container.querySelectorAll<HTMLElement>(":scope > button, :scope > [role='button']")];
  if (buttons.length !== 2) return null;
  const map = new Map<string, HTMLElement>();
  for (const b of buttons) {
    const text = clean(b.textContent).toLowerCase();
    if (text === "yes" || text === "no") map.set(text, b);
  }
  return map.size === 2 ? map : null;
}

/** Describes every visible form control, button and blocker in this frame. */
export function buildSnapshot(doc: Document, registry: Registry): Omit<FormSnapshot, "ats"> & { ats: string | null } {
  const fields: FormField[] = [];

  const controls = deepQueryAll<HTMLElement>(doc, "input, select, textarea, [role='combobox']:not(input)").filter(
    (el) => !(el as HTMLInputElement).disabled && !SKIP_INPUT_TYPES.has((el as HTMLInputElement).type),
  );

  const grouped = new Set<Element>();
  for (const el of controls) {
    if (grouped.has(el)) continue;

    // Yes/No as two buttons over a hidden input (Ashby and other React forms).
    const yesNo = el instanceof HTMLInputElement ? yesNoButtons(el) : null;
    if (yesNo) {
      const id = registry.idFor(el, "f");
      registry.fields.set(id, { kind: "buttons", buttons: yesNo });
      for (const b of yesNo.values()) registry.claimed.add(b);
      const pressed = [...yesNo].find(([, b]) => b.getAttribute("aria-pressed") === "true")?.[0] ?? null;
      const options = [...yesNo.keys()].map((value) => ({ value, label: value === "yes" ? "Yes" : "No" }));
      fields.push(field(id, el, resolveLabel(el), "radio", options, pressed));
      continue;
    }

    // File inputs are usually hidden behind a styled button, so they are kept even when invisible.
    const isFile = el instanceof HTMLInputElement && el.type === "file";
    if (!isFile && !isVisible(el)) continue;

    if (el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox")) {
      const members = groupMembers(el).filter(isVisible);
      if (el.type === "checkbox" && members.length <= 1) {
        const id = registry.idFor(el, "f");
        registry.fields.set(id, { kind: "single", el });
        fields.push(field(id, el, resolveLabel(el), "checkbox", [], el.checked));
        continue;
      }
      for (const m of members) grouped.add(m);
      const labels = members.map(optionLabel);
      // Option values must be unique; some sites give every checkbox value="on".
      const values =
        new Set(members.map((m) => m.value)).size === members.length ? members.map((m) => m.value) : labels;
      const id = registry.idFor(members[0] ?? el, "f");
      registry.fields.set(id, { kind: "group", els: members, values });
      const options = members.map((_, i) => ({ value: values[i] ?? "", label: labels[i] ?? "" }));
      const checked = members.flatMap((m, i) => (m.checked ? [values[i] ?? ""] : []));
      const type: FieldType = el.type === "radio" ? "radio" : "checkbox_group";
      fields.push(
        field(id, el, groupQuestion(members), type, options, type === "radio" ? (checked[0] ?? null) : checked),
      );
      continue;
    }

    const id = registry.idFor(el, "f");
    registry.fields.set(id, { kind: "single", el });
    const label = resolveLabel(el);
    if (el instanceof HTMLSelectElement) {
      const options = [...el.options].map((o) => ({ value: o.value, label: clean(o.textContent) }));
      fields.push(field(id, el, label, "select", options, el.value || null));
    } else if (el instanceof HTMLTextAreaElement) {
      fields.push(field(id, el, label, "textarea", [], el.value || null));
    } else if (el instanceof HTMLInputElement) {
      const type = inputType(el);
      const value = type === "file" ? (el.files?.length ? (el.files[0]?.name ?? null) : null) : el.value || null;
      fields.push(field(id, el, label, type, [], value));
    } else {
      fields.push(field(id, el, label, "combobox", [], clean(el.textContent) || null));
    }
  }

  const buttons: PageButton[] = [];
  for (const el of deepQueryAll<HTMLElement>(
    doc,
    "button, input[type='submit'], input[type='button'], [role='button'], a[role='button']",
  )) {
    if (registry.claimed.has(el) || !isVisible(el) || (el as HTMLButtonElement).disabled) continue;
    const label = clean(el.getAttribute("aria-label") ?? (el as HTMLInputElement).value ?? "") || clean(el.textContent);
    if (!label && (el as HTMLButtonElement).type !== "submit") continue;
    const id = registry.idFor(el, "b");
    registry.buttons.set(id, el);
    buttons.push({ id, label, kind: buttonKind(label, el) });
  }

  const errors = deepQueryAll<HTMLElement>(doc, "[role='alert'], .error-message, .errors, [aria-live='assertive']")
    .filter(isVisible)
    .map((e) => clean(e.textContent))
    .filter((t) => t.length > 0 && t.length < 300);

  return {
    url: doc.location?.href ?? "",
    title: doc.title,
    ats: detectAts(doc),
    step: detectStep(doc),
    fields,
    buttons,
    blockers: detectBlockers(doc, fields.length),
    errors: [...new Set(errors)],
  };

  function field(
    id: string,
    el: Element,
    label: string,
    type: FieldType,
    options: FormField["options"],
    currentValue: FieldValue,
  ): FormField {
    return {
      id,
      frameId: 0,
      label,
      name: el.getAttribute("name"),
      placeholder: el.getAttribute("placeholder"),
      autocomplete: el.getAttribute("autocomplete"),
      type,
      required: isRequired(el, label),
      options,
      section: resolveSection(el),
      currentValue,
      error: errorFor(el),
    };
  }
}

/** Readable page text for job descriptions and confirmation pages, capped to keep MCP responses small. */
export function pageText(doc: Document, maxChars = 30_000): string {
  const main = doc.querySelector("main, [role='main'], article") ?? doc.body;
  // biome-ignore lint/performance/useDomNodeTextContent: innerText keeps the rendered line breaks between sections.
  const text = (main as HTMLElement | null)?.innerText ?? main?.textContent ?? "";
  return text
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars);
}
