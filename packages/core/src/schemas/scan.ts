import { z } from "zod";

/** Job boards the scanner reads through their public APIs. */
export const scanSourceTypeSchema = z.enum(["greenhouse_board", "lever_board", "ashby_board"]);
export type ScanSourceType = z.infer<typeof scanSourceTypeSchema>;

export const scanSourceInputSchema = z.object({
  type: scanSourceTypeSchema,
  /** The board's slug in its URL, e.g. `acme` in job-boards.greenhouse.io/acme. */
  board: z.string().trim().min(1).max(200),
  label: z.string().trim().max(200).nullable().default(null),
  enabled: z.boolean().default(true),
  intervalHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 7)
    .default(12),
});
export type ScanSourceInput = z.input<typeof scanSourceInputSchema>;

export const scanSourcePatchSchema = scanSourceInputSchema
  .pick({ label: true, enabled: true, intervalHours: true })
  .partial();
export type ScanSourcePatch = z.infer<typeof scanSourcePatchSchema>;

export const scanResultSchema = z.object({
  found: z.number().int(),
  added: z.number().int(),
  queued: z.number().int(),
  /** Matched an exclusion or scored too low to keep. */
  filtered: z.number().int(),
  error: z.string().nullable(),
});
export type ScanResult = z.infer<typeof scanResultSchema>;
