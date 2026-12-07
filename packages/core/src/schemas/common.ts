import { z } from "zod";

/** Who made a change. Every write to user data is attributed to one of these. */
export const changeSourceSchema = z.enum(["web", "mcp", "resume_import", "system"]);
export type ChangeSource = z.infer<typeof changeSourceSchema>;

/** Partial calendar date: `YYYY`, `YYYY-MM` or `YYYY-MM-DD` (resumes rarely give full dates). */
export const partialDateSchema = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/, {
  message: "Expected YYYY, YYYY-MM or YYYY-MM-DD",
});

export const nullableString = z.string().trim().nullable().default(null);
