import { z } from "zod";
import { answerScopeSchema, answerTypeSchema, answerValueSchema } from "./answers.ts";

/** A question the LLM couldn't answer during an unattended run, left for the user in the web inbox. */
export const questionDeferSchema = z.object({
  question: z.string().trim().min(1),
  /** The form field's type (text, select, radio, …), so the inbox can offer the right input. */
  fieldType: z.string().trim().min(1).default("text"),
  options: z.array(z.string()).default([]),
  jobId: z.string().nullable().default(null),
  company: z.string().trim().min(1).nullable().default(null),
});
export type QuestionDefer = z.input<typeof questionDeferSchema>;

export const questionAnswerSchema = z.object({
  answer: answerValueSchema,
  answerType: answerTypeSchema.optional(),
  /** `company` saves it only for the question's company (e.g. "Why do you want to work here?"). */
  scope: answerScopeSchema.default("global"),
});
export type QuestionAnswer = z.input<typeof questionAnswerSchema>;
