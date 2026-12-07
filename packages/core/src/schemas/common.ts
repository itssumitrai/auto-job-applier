import { z } from "zod";

/** Who made a change. Every write to user data is attributed to one of these. */
export const changeSourceSchema = z.enum(["web", "mcp", "resume_import", "system"]);
export type ChangeSource = z.infer<typeof changeSourceSchema>;

/** Partial calendar date: `YYYY`, `YYYY-MM` or `YYYY-MM-DD` (resumes rarely give full dates). */
export const partialDateSchema = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/, {
  message: "Expected YYYY, YYYY-MM or YYYY-MM-DD",
});

export const nullableString = z.string().trim().nullable().default(null);

/**
 * Patch schema for an object schema. Zod 4 applies `.default()` even inside `.partial()`, which would turn a partial
 * update into a reset of every omitted field; this strips top-level defaults so absent keys stay absent.
 */
export function patchSchemaOf<T extends z.ZodObject>(schema: T): z.ZodType<Partial<z.infer<T>>> {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => {
      const inner = field instanceof z.ZodDefault ? (field.unwrap() as z.ZodType) : (field as z.ZodType);
      return [key, inner.optional()];
    }),
  );
  return z.object(shape) as unknown as z.ZodType<Partial<z.infer<T>>>;
}
