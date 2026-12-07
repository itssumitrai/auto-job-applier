import type { LlmClient } from "@aja/llm";
import { heuristicParse } from "./heuristics.ts";
import { type ParsedResume, parsedResumeSchema } from "./schema.ts";

export const RESUME_SYSTEM_PROMPT = `You extract structured data from resumes.
Rules:
- Copy facts exactly as written. Never invent, infer or embellish anything that is not in the text.
- Use null for anything not present. Use empty arrays for missing sections.
- Dates: "YYYY-MM" when month is known, "YYYY" when only the year is known. A role with "Present"/"Current" as its end
  has isCurrent=true and endDate=null.
- highlights are the bullet points under a role or project, verbatim, one per entry.
- skills: one entry per distinct skill; category is the heading it was listed under, if any.
- Links: full URLs; add "https://" if the resume omits the scheme.`;

export type ParseMethod = "llm" | "heuristic";

export interface ParseResult {
  resume: ParsedResume;
  method: ParseMethod;
}

/** Contact fields the regex is good at; used to fill gaps left by the LLM. */
const CONTACT_FIELDS = ["email", "phone", "linkedin", "github", "firstName", "lastName"] as const;

/**
 * Structures resume text with the user's connected LLM, falling back to regex heuristics when no LLM is connected.
 * The MCP path (the user's own LLM client parses and calls `profile_import`) bypasses this function.
 */
export async function parseResume(text: string, llm?: LlmClient): Promise<ParseResult> {
  const heuristic = heuristicParse(text);
  if (!llm) return { resume: heuristic, method: "heuristic" };

  const resume = await llm.generateObject(parsedResumeSchema, {
    system: RESUME_SYSTEM_PROMPT,
    prompt: `Resume text:\n"""\n${text}\n"""`,
  });
  for (const field of CONTACT_FIELDS) resume[field] ??= heuristic[field];
  return { resume, method: "llm" };
}
