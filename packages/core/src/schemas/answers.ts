import { z } from "zod";

export const answerTypeSchema = z.enum(["text", "boolean", "number", "date", "choice", "multi_choice"]);
export type AnswerType = z.infer<typeof answerTypeSchema>;

/** `global` answers apply everywhere; `company` answers only for one employer (e.g. "Why do you want to work here?"). */
export const answerScopeSchema = z.enum(["global", "company"]);
export type AnswerScope = z.infer<typeof answerScopeSchema>;

export const answerValueSchema = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);
export type AnswerValue = z.infer<typeof answerValueSchema>;

export const answerInputSchema = z
  .object({
    question: z.string().trim().min(1),
    answer: answerValueSchema,
    answerType: answerTypeSchema.default("text"),
    /** Stable semantic key such as `work_auth.us` when the question maps to a known concept. */
    canonicalKey: z.string().trim().min(1).nullable().default(null),
    scope: answerScopeSchema.default("global"),
    /** Company name for `company` scope. */
    company: z.string().trim().min(1).nullable().default(null),
    tags: z.array(z.string().trim().min(1)).default([]),
  })
  .refine((a) => a.scope === "global" || a.company !== null, {
    message: "company is required when scope is 'company'",
    path: ["company"],
  });
export type AnswerInput = z.input<typeof answerInputSchema>;

export const answerPatchSchema = z.object({
  question: z.string().trim().min(1).optional(),
  answer: answerValueSchema.optional(),
  answerType: answerTypeSchema.optional(),
  canonicalKey: z.string().trim().min(1).nullable().optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
});
export type AnswerPatch = z.infer<typeof answerPatchSchema>;
