import { type ImportBatch, jobPatchSchema, jobStatusSchema } from "@aja/core";
import { collectLinks, startImport } from "@aja/scanner";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { json, MCP, type McpContext } from "./context.ts";

const WAIT_MS = 30_000;

/** Compact batch view for the LLM: one line per link plus counts. */
function batchSummary(batch: ImportBatch) {
  const byOutcome: Record<string, number> = {};
  for (const item of batch.items) byOutcome[item.outcome] = (byOutcome[item.outcome] ?? 0) + 1;
  return {
    batchId: batch.id,
    status: batch.status,
    byOutcome,
    items: batch.items.map(({ input, outcome, reason, jobId, ats }) => ({ link: input, outcome, reason, jobId, ats })),
  };
}

export function registerJobTools(server: McpServer, ctx: McpContext): void {
  const { core } = ctx;

  server.registerTool(
    "jobs_add",
    {
      title: "Add job links",
      description:
        "Add one or many job links (or text containing them) to the user's jobs. Links are cleaned, deduplicated " +
        "and looked up for title/company. Outcomes per link: ready, duplicate, needs_browser (will be read in the " +
        "browser), job_board (a whole board, not a job), closed, invalid. With `queue: true` ready jobs are queued " +
        "for applying. Waits up to 30 s; if still processing, check jobs_import_status.",
      inputSchema: {
        urls: z.array(z.string()).max(500).optional(),
        text: z.string().optional().describe("Free text with links, e.g. what the user pasted"),
        label: z.string().optional(),
        priority: z.number().int().min(-10).max(10).optional(),
        queue: z.boolean().optional(),
      },
    },
    async (input) => {
      try {
        collectLinks(input);
      } catch (error) {
        return { ...json({ error: (error as Error).message }), isError: true };
      }
      const { batch, done } = startImport(core, input, { fetch: ctx.fetch }, MCP);
      const finished = await Promise.race([
        done,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS).unref()),
      ]).catch(() => null);
      return json(batchSummary(finished ?? core.jobs.getBatch(batch.id)));
    },
  );

  server.registerTool(
    "jobs_import_status",
    {
      title: "Job import progress",
      description: "Progress and per-link outcomes of a jobs_add import.",
      inputSchema: { batchId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ batchId }) => json(batchSummary(core.jobs.getBatch(batchId))),
  );

  server.registerTool(
    "jobs_list",
    {
      title: "List jobs",
      description: "The user's jobs, newest first, with status counts. Filter by status or search title/company.",
      inputSchema: {
        status: z.array(jobStatusSchema).optional(),
        search: z.string().optional(),
        limit: z.number().int().positive().max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ status, search, limit = 50 }) =>
      json({
        counts: core.jobs.counts(),
        jobs: core.jobs
          .list({ status, search, limit })
          .map(({ id, title, company, location, status: s, ats, priority, score, canonicalUrl, applyUrl }) => ({
            id,
            title,
            company,
            location,
            status: s,
            ats,
            priority,
            score,
            url: applyUrl ?? canonicalUrl,
          })),
      }),
  );

  server.registerTool(
    "jobs_get",
    {
      title: "Get a job",
      description: "Full details of a job, including its description and past application attempts.",
      inputSchema: { jobId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ jobId }) => {
      const { dedupeHash: _hash, ...job } = core.jobs.get(jobId);
      return json({ ...job, applications: core.jobs.applications(jobId) });
    },
  );

  server.registerTool(
    "jobs_update",
    {
      title: "Update a job",
      description:
        "Correct a job's details or status (e.g. queue it, skip it, fill in the title you read from the page).",
      inputSchema: { jobId: z.string(), patch: jobPatchSchema },
    },
    async ({ jobId, patch }) => json(core.jobs.update(jobId, patch, MCP)),
  );
}
