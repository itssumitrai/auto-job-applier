import { applicationFinishSchema, questionDeferSchema } from "@aja/core";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { json, MCP, type McpContext } from "./context.ts";

const DESCRIPTION_LIMIT = 6000;

export function registerQueueTools(server: McpServer, { core }: McpContext): void {
  server.registerTool(
    "queue_next",
    {
      title: "Next queued job",
      description:
        "Claim the next job from the user's queue (highest priority first). Marks it in progress and returns its " +
        "details and an `applicationId` for application_log. Returns `empty: true` when nothing is queued.",
      inputSchema: {},
    },
    async () => {
      const claimed = core.jobs.claimNext(MCP);
      if (!claimed) return json({ empty: true, counts: core.jobs.counts() });
      const { job, application } = claimed;
      return json({
        applicationId: application.id,
        job: {
          id: job.id,
          title: job.title,
          company: job.company,
          location: job.location,
          ats: job.ats,
          url: job.applyUrl ?? job.canonicalUrl,
          /** LinkedIn listing without a known application page: call job_resolve_apply first. */
          needsApplyUrl: job.source === "linkedin" && !job.applyUrl,
          notes: job.userNotes,
          description: job.description?.slice(0, DESCRIPTION_LIMIT) ?? null,
        },
        remainingQueued: core.jobs.counts().queued ?? 0,
      });
    },
  );

  server.registerTool(
    "application_start",
    {
      title: "Start applying to a job",
      description: "Open an application for a job the user picked (not from the queue). Returns an `applicationId`.",
      inputSchema: { jobId: z.string() },
    },
    async ({ jobId }) => json({ applicationId: core.jobs.startApplication(jobId, MCP).id }),
  );

  server.registerTool(
    "application_log",
    {
      title: "Record the outcome",
      description:
        "Record how an application ended: `submitted` (only after form_submit returned submitted), `needs_input` " +
        "(questions deferred with questions_defer, or the user must confirm later), `skipped`, or `failed` (with " +
        "notes on why, e.g. a blocker). Include the fields you filled.",
      inputSchema: {
        applicationId: z.string(),
        status: applicationFinishSchema.shape.status,
        notes: z.string().optional(),
        filledFields: z
          .array(z.object({ label: z.string(), value: z.string(), source: z.string().optional() }))
          .max(300)
          .optional(),
      },
    },
    async ({ applicationId, status, notes, filledFields }) => {
      const application = core.jobs.finishApplication(
        applicationId,
        { status, notes: notes ?? null, filledFields },
        MCP,
      );
      return json({ ok: true, jobId: application.jobId, status: application.status });
    },
  );

  server.registerTool(
    "questions_defer",
    {
      title: "Leave a question for the user",
      description:
        "Unattended runs only (the user isn't in the chat): record a question you couldn't answer from saved data, " +
        "for the user's web inbox. Then log the application as needs_input and move on. When the user answers, " +
        "the answer is saved and the job returns to the queue.",
      inputSchema: questionDeferSchema.shape,
    },
    async (input) => {
      const { question, created } = core.questions.defer(input, MCP);
      return json({ id: question.id, created });
    },
  );
}
