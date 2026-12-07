import { answerScopeSchema, answerTypeSchema, answerValueSchema } from "@aja/core";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { json, MCP, type McpContext } from "./context.ts";

export function registerAnswerTools(server: McpServer, { core }: McpContext): void {
  server.registerTool(
    "answers_search",
    {
      title: "Search saved answers",
      description:
        "Find saved answers for a form question before asking the user. Returns ranked matches: `exact` (same " +
        "question) or `similar` (similar wording; check it really means the same thing). Pass `company` so " +
        "company-specific answers are included.",
      inputSchema: {
        question: z.string().min(1),
        company: z.string().optional(),
        limit: z.number().int().positive().max(20).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ question, company, limit }) =>
      json(
        core.answers.search(question, { company, limit }).map(({ answer, score, match }) => ({
          id: answer.id,
          question: answer.question,
          answer: answer.answer,
          answerType: answer.answerType,
          scope: answer.scope,
          company: answer.scopeRef || undefined,
          match,
          score: Math.round(score * 100) / 100,
        })),
      ),
  );

  server.registerTool(
    "answers_save",
    {
      title: "Save an answer",
      description:
        "Save the user's answer to a form question so it is never asked again. Saving the same question again " +
        "updates it. Use scope `company` (with `company`) for employer-specific questions such as 'Why do you want " +
        "to work here?'. Only save answers the user gave or confirmed.",
      inputSchema: {
        question: z.string().min(1),
        answer: answerValueSchema,
        answerType: answerTypeSchema.optional(),
        scope: answerScopeSchema.optional(),
        company: z.string().optional(),
        tags: z.array(z.string()).optional(),
      },
    },
    async ({ question, answer, answerType, scope, company, tags }) => {
      const result = core.answers.save({ question, answer, answerType, scope, company: company ?? null, tags }, MCP);
      return json({ id: result.answer.id, created: result.created });
    },
  );

  server.registerTool(
    "answers_mark_used",
    {
      title: "Mark answer used",
      description: "Record that a saved answer was used on a form (keeps rankings useful).",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      core.answers.markUsed(id);
      return json({ ok: true });
    },
  );
}
