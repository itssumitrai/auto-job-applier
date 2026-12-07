import {
  type ChangeSource,
  type Core,
  type ItemData,
  type ItemKind,
  itemKinds,
  itemSchemas,
  normalizeQuestion,
  type Profile,
  type ProfileField,
  type ProfilePatch,
  partialDateSchema,
  profilePatchSchema,
} from "@aja/core";
import { z } from "zod";
import type { ParsedResume } from "./schema.ts";

type ItemsByKind = { [K in ItemKind]: ItemData<K>[] };

/** A parsed resume converted into validated core inputs. */
export interface ResumeImport {
  profile: ProfilePatch;
  items: ItemsByKind;
}

const cleanDate = (value: string | null): string | null => (partialDateSchema.safeParse(value).success ? value : null);
const cleanEmail = (value: string | null): string | null => (z.email().safeParse(value).success ? value : null);
const nonEmpty = (value: string | null): string | null => (value?.trim() ? value.trim() : null);

/** Keeps only items that validate, so one malformed entry never sinks the whole import. */
function validItems<K extends ItemKind>(kind: K, inputs: unknown[]): ItemData<K>[] {
  return inputs.flatMap((input) => {
    const parsed = itemSchemas[kind].safeParse(input);
    return parsed.success ? [parsed.data as ItemData<K>] : [];
  });
}

export function toImport(resume: ParsedResume): ResumeImport {
  const profile: ProfilePatch = {};
  for (const field of ["firstName", "middleName", "lastName", "phone", "headline", "summary"] as const) {
    const value = nonEmpty(resume[field]);
    if (value) profile[field] = value;
  }
  const email = cleanEmail(resume.email);
  if (email) profile.email = email;

  const address = { city: nonEmpty(resume.city), region: nonEmpty(resume.region), country: nonEmpty(resume.country) };
  if (Object.values(address).some(Boolean))
    profile.address = { line1: null, line2: null, postalCode: null, ...address };

  const links = {
    linkedin: nonEmpty(resume.linkedin),
    github: nonEmpty(resume.github),
    website: nonEmpty(resume.website),
  };
  if (Object.values(links).some(Boolean)) profile.links = { portfolio: null, other: [], ...links };

  return {
    profile,
    items: {
      experience: validItems(
        "experience",
        resume.experience.map((e) => ({ ...e, startDate: cleanDate(e.startDate), endDate: cleanDate(e.endDate) })),
      ),
      education: validItems(
        "education",
        resume.education.map((e) => ({ ...e, startDate: cleanDate(e.startDate), endDate: cleanDate(e.endDate) })),
      ),
      skill: validItems("skill", resume.skills),
      project: validItems("project", resume.projects),
      certification: validItems(
        "certification",
        resume.certifications.map((c) => ({ ...c, issueDate: cleanDate(c.issueDate) })),
      ),
      language: validItems(
        "language",
        resume.languages.filter((l) => l.proficiency !== null),
      ),
    },
  };
}

export interface ProfileFieldProposal {
  field: ProfileField;
  current: unknown;
  proposed: unknown;
  /** The user edited this field by hand; accepting overwrites their edit. */
  locked: boolean;
}

export interface ItemProposal<K extends ItemKind = ItemKind> {
  index: number;
  data: ItemData<K>;
  /** Id of an existing item that looks like the same entry. */
  duplicateOf: string | null;
}

export interface ImportPlan {
  profile: ProfileFieldProposal[];
  items: { [K in ItemKind]: ItemProposal<K>[] };
}

export interface ImportSelection {
  profileFields: ProfileField[];
  items: Partial<Record<ItemKind, number[]>>;
}

const n = (value: unknown) => normalizeQuestion(String(value ?? ""));

const identity: { [K in ItemKind]: (data: ItemData<K>) => string } = {
  experience: (d) => `${n(d.company)}|${n(d.title)}`,
  education: (d) => `${n(d.school)}|${n(d.degree)}`,
  skill: (d) => n(d.name),
  project: (d) => n(d.name),
  certification: (d) => n(d.name),
  language: (d) => n(d.name),
};

/** Nested objects from the resume only fill gaps; they never blank out fields the resume doesn't mention. */
function mergeNested(current: unknown, proposed: unknown): unknown {
  if (!current || !proposed || typeof current !== "object" || Array.isArray(current)) return proposed;
  const merged: Record<string, unknown> = { ...(current as Record<string, unknown>) };
  for (const [key, value] of Object.entries(proposed as Record<string, unknown>)) {
    if (value !== null && !(Array.isArray(value) && value.length === 0)) merged[key] = value;
  }
  return merged;
}

/** Compares the import with current data, for the review screen. Unchanged fields are omitted. */
export function buildImportPlan(core: Core, imp: ResumeImport): ImportPlan {
  const state = core.profile.getState();
  const locked = new Set(state.lockedFields);

  const profile = (Object.entries(imp.profile) as [ProfileField, unknown][]).flatMap(([field, value]) => {
    const current = state.profile[field];
    const proposed = mergeNested(current, value);
    if (JSON.stringify(current) === JSON.stringify(proposed)) return [];
    return [{ field, current, proposed, locked: locked.has(field) }];
  });

  const items = {} as ImportPlan["items"];
  for (const kind of itemKinds) {
    const keyOf = identity[kind] as (data: ItemData<ItemKind>) => string;
    const existing = new Map(core.items.list(kind).map((item) => [keyOf(item.data), item.id]));
    (items as Record<ItemKind, ItemProposal[]>)[kind] = imp.items[kind].map((data, index) => ({
      index,
      data,
      duplicateOf: existing.get(keyOf(data)) ?? null,
    }));
  }
  return { profile, items };
}

/** Pre-ticks everything that won't overwrite a manual edit or duplicate an existing entry. */
export function defaultSelection(plan: ImportPlan): ImportSelection {
  return {
    profileFields: plan.profile.filter((p) => !p.locked).map((p) => p.field),
    items: Object.fromEntries(
      itemKinds.map((kind) => [kind, plan.items[kind].filter((i) => !i.duplicateOf).map((i) => i.index)]),
    ),
  };
}

export interface ImportOutcome {
  changedFields: ProfileField[];
  createdItems: number;
}

/** Applies the user's reviewed selection. Selected locked fields are overwritten: the user explicitly chose them. */
export function applyImport(
  core: Core,
  imp: ResumeImport,
  selection: ImportSelection,
  source: ChangeSource = "resume_import",
): ImportOutcome {
  const plan = buildImportPlan(core, imp);
  const selected = new Set(selection.profileFields);
  const patch: Partial<Profile> = {};
  for (const proposal of plan.profile) {
    if (selected.has(proposal.field)) (patch as Record<string, unknown>)[proposal.field] = proposal.proposed;
  }
  const { changed } = core.profile.update(profilePatchSchema.parse(patch), { source, overrideLocked: true });

  let createdItems = 0;
  for (const kind of itemKinds) {
    for (const index of new Set(selection.items[kind] ?? [])) {
      const data = imp.items[kind][index];
      if (data === undefined) continue;
      core.items.create(kind, data, { source });
      createdItems++;
    }
  }
  return { changedFields: changed, createdItems };
}
