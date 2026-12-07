import { z } from "zod";

/*
 * The form model shared by the extension (which builds snapshots from the DOM) and the Hub (which decides what to
 * fill). Everything here is plain data: no DOM types, so it runs in Node and in the browser.
 */

export const fieldTypeSchema = z.enum([
  "text",
  "email",
  "tel",
  "url",
  "number",
  "date",
  "textarea",
  "select",
  "combobox",
  "radio",
  "checkbox",
  "checkbox_group",
  "file",
  "unknown",
]);
export type FieldType = z.infer<typeof fieldTypeSchema>;

export const fieldOptionSchema = z.object({ value: z.string(), label: z.string() });
export type FieldOption = z.infer<typeof fieldOptionSchema>;

export const fieldValueSchema = z.union([z.string(), z.array(z.string()), z.boolean(), z.null()]);
export type FieldValue = z.infer<typeof fieldValueSchema>;

export const formFieldSchema = z.object({
  /** Stable id assigned by the extension (data attribute), unique within the tab. */
  id: z.string(),
  frameId: z.number().int().default(0),
  label: z.string(),
  name: z.string().nullable().default(null),
  placeholder: z.string().nullable().default(null),
  /** HTML autocomplete token, e.g. `given-name`. */
  autocomplete: z.string().nullable().default(null),
  type: fieldTypeSchema,
  required: z.boolean().default(false),
  options: z.array(fieldOptionSchema).default([]),
  /** Heading or fieldset legend the field sits under, e.g. "Voluntary Self-Identification". */
  section: z.string().nullable().default(null),
  currentValue: fieldValueSchema.default(null),
  /** Validation message currently shown next to the field. */
  error: z.string().nullable().default(null),
});
export type FormField = z.infer<typeof formFieldSchema>;

export const blockerSchema = z.object({
  kind: z.enum(["captcha", "login", "account_required", "unsupported", "other"]),
  detail: z.string(),
});
export type Blocker = z.infer<typeof blockerSchema>;

export const pageButtonSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(["next", "back", "submit", "add", "other"]),
});
export type PageButton = z.infer<typeof pageButtonSchema>;

export const formSnapshotSchema = z.object({
  url: z.string(),
  title: z.string(),
  /** Detected applicant tracking system, e.g. `greenhouse`; null for unknown sites. */
  ats: z.string().nullable().default(null),
  step: z.object({ current: z.number().int(), total: z.number().int().nullable() }).nullable().default(null),
  fields: z.array(formFieldSchema),
  buttons: z.array(pageButtonSchema).default([]),
  blockers: z.array(blockerSchema).default([]),
  /** Page-level error messages (e.g. "Please fix the errors below"). */
  errors: z.array(z.string()).default([]),
});
export type FormSnapshot = z.infer<typeof formSnapshotSchema>;
