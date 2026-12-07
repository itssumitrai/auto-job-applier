import { type Core, jobPatchSchema, jobStatusSchema } from "@aja/core";
import { collectLinks, type Fetch, startImport } from "@aja/scanner";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const WEB = { source: "web" } as const;
const idParams = z.object({ id: z.string().min(1) });
const listQuery = z.object({
  status: z
    .string()
    .transform((s) => s.split(","))
    .pipe(z.array(jobStatusSchema))
    .optional(),
  batchId: z.string().optional(),
  q: z.string().optional(),
  limit: z.coerce.number().int().positive().max(1000).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});
export const importBodySchema = z.object({
  text: z.string().max(2_000_000).optional(),
  urls: z.array(z.string()).max(500).optional(),
  label: z.string().trim().max(200).nullable().optional(),
  priority: z.number().int().min(-10).max(10).optional(),
  queue: z.boolean().optional(),
});

export function registerJobRoutes(app: FastifyInstance, core: Core, fetch: Fetch): void {
  app.get("/api/jobs", async (request) => {
    const { q, ...query } = listQuery.parse(request.query);
    return core.jobs.list({ ...query, search: q });
  });

  app.get("/api/jobs/counts", async (request) =>
    core.jobs.counts(z.object({ batchId: z.string().optional() }).parse(request.query).batchId),
  );

  app.get("/api/jobs/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    return { ...core.jobs.get(id), applications: core.jobs.applications(id) };
  });

  app.patch("/api/jobs/:id", async (request) =>
    core.jobs.update(idParams.parse(request.params).id, jobPatchSchema.parse(request.body), WEB),
  );

  app.delete("/api/jobs/:id", async (request, reply) => {
    core.jobs.remove(idParams.parse(request.params).id, WEB);
    return reply.code(204).send();
  });

  /** Queue (or un-queue) several jobs at once from the review table. */
  app.post("/api/jobs/bulk-status", async (request) => {
    const { ids, status } = z
      .object({ ids: z.array(z.string()).min(1).max(1000), status: z.enum(["queued", "discovered", "skipped"]) })
      .parse(request.body);
    return ids.map((id) => core.jobs.update(id, { status }, WEB));
  });

  /** Starts importing links in the background; poll the batch (or listen to SSE) for progress. */
  app.post("/api/jobs/import", async (request, reply) => {
    const body = importBodySchema.parse(request.body);
    try {
      collectLinks(body);
    } catch (error) {
      return reply.code(400).send({ error: "no_links", message: (error as Error).message });
    }
    const { batch, done } = startImport(core, body, { fetch }, WEB);
    done.catch((error: unknown) => request.log.error(error, "link import failed"));
    return reply.code(202).send(batch);
  });

  app.get("/api/jobs/imports", async () => core.jobs.listBatches());

  app.get("/api/jobs/imports/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    return { ...core.jobs.getBatch(id), counts: core.jobs.counts(id) };
  });
}
