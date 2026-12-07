import { z } from "zod";

/** discovered → queued → in_progress → needs_input / submitted, or skipped / failed / duplicate. */
export const jobStatusSchema = z.enum([
  "discovered",
  "queued",
  "in_progress",
  "needs_input",
  "submitted",
  "skipped",
  "failed",
  "duplicate",
]);
export type JobStatus = z.infer<typeof jobStatusSchema>;

/** Where a job came from: a link the user added, or a scanner connector. */
export const jobSourceSchema = z.enum(["manual", "greenhouse", "lever", "ashby", "linkedin"]);
export type JobSource = z.infer<typeof jobSourceSchema>;

export const jobInputSchema = z.object({
  source: jobSourceSchema,
  /** The connector's id for the posting, when it has one. */
  externalId: z.string().nullable().default(null),
  /** The URL as given; `canonicalUrl` (normalized, tracking params removed) is what deduplicates. */
  listingUrl: z.url(),
  canonicalUrl: z.url(),
  applyUrl: z.url().nullable().default(null),
  ats: z.string().nullable().default(null),
  title: z.string().trim().nullable().default(null),
  company: z.string().trim().nullable().default(null),
  location: z.string().trim().nullable().default(null),
  remote: z.boolean().nullable().default(null),
  salaryText: z.string().trim().nullable().default(null),
  description: z.string().nullable().default(null),
  status: jobStatusSchema.default("discovered"),
  priority: z.number().int().min(-10).max(10).default(0),
  userNotes: z.string().nullable().default(null),
  importBatchId: z.string().nullable().default(null),
});
export type JobInput = z.input<typeof jobInputSchema>;

/** What the user (web) or the LLM (MCP) may change on a job. */
export const jobPatchSchema = z.object({
  title: z.string().trim().nullable().optional(),
  company: z.string().trim().nullable().optional(),
  location: z.string().trim().nullable().optional(),
  applyUrl: z.url().nullable().optional(),
  ats: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  salaryText: z.string().trim().nullable().optional(),
  remote: z.boolean().nullable().optional(),
  priority: z.number().int().min(-10).max(10).optional(),
  userNotes: z.string().nullable().optional(),
  status: jobStatusSchema.optional(),
  score: z.number().min(0).max(100).nullable().optional(),
  scoreReasons: z.array(z.string()).optional(),
});
export type JobPatch = z.infer<typeof jobPatchSchema>;

export const applicationStatusSchema = z.enum(["in_progress", "submitted", "needs_input", "skipped", "failed"]);
export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

export const filledFieldSchema = z.object({ label: z.string(), value: z.string(), source: z.string().optional() });

export const applicationFinishSchema = z.object({
  status: applicationStatusSchema.exclude(["in_progress"]),
  notes: z.string().nullable().default(null),
  filledFields: z.array(filledFieldSchema).default([]),
});
export type ApplicationFinish = z.input<typeof applicationFinishSchema>;

/** What happened to one link in an import. */
export const importOutcomeSchema = z.enum([
  "pending",
  "ready",
  "duplicate",
  "needs_browser",
  "job_board",
  "closed",
  "invalid",
]);
export type ImportOutcome = z.infer<typeof importOutcomeSchema>;

export const importItemSchema = z.object({
  input: z.string(),
  canonicalUrl: z.string().nullable(),
  outcome: importOutcomeSchema,
  reason: z.string().nullable(),
  jobId: z.string().nullable(),
  ats: z.string().nullable(),
});
export type ImportItem = z.infer<typeof importItemSchema>;
