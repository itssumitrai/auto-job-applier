import { type Core, type ScanSourceInput, scanSourceInputSchema, scanSourcePatchSchema } from "@aja/core";
import { boardFromUrl, runScan, type ScanDeps } from "@aja/scanner";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const WEB = { source: "web" } as const;
const idParams = z.object({ id: z.string().min(1) });
/** Either a board link the user pasted, or the type and board directly. */
const addBody = z.union([
  z.object({ url: z.string().min(1), intervalHours: z.number().int().optional() }),
  scanSourceInputSchema,
]);

export function registerScanSourceRoutes(app: FastifyInstance, core: Core, deps: ScanDeps): void {
  app.get("/api/scan-sources", async () => core.scanSources.list());

  app.post("/api/scan-sources", async (request, reply) => {
    const body = addBody.parse(request.body);
    let input: ScanSourceInput = body as ScanSourceInput;
    if ("url" in body) {
      const board = boardFromUrl(body.url);
      if (!board) {
        return reply.code(400).send({
          error: "not_a_board",
          message: "That isn't a Greenhouse, Lever or Ashby job board link, or a LinkedIn job search",
        });
      }
      input = body.intervalHours ? { ...board, intervalHours: body.intervalHours } : board;
    }
    if (input.type === "linkedin_search" && !core.settings.get("app").linkedinScanning) {
      return reply.code(400).send({
        error: "linkedin_disabled",
        message: "Turn on LinkedIn scanning in Settings first",
      });
    }
    const result = core.scanSources.add(input, WEB);
    // Scan a new board right away so the user sees what it finds.
    if (result.created) void runScan(core, result.scanSource, deps).catch((e: unknown) => app.log.error(e));
    return reply.code(result.created ? 201 : 200).send(result.scanSource);
  });

  app.patch("/api/scan-sources/:id", async (request) =>
    core.scanSources.update(idParams.parse(request.params).id, scanSourcePatchSchema.parse(request.body), WEB),
  );

  app.delete("/api/scan-sources/:id", async (request, reply) => {
    core.scanSources.remove(idParams.parse(request.params).id, WEB);
    return reply.code(204).send();
  });

  app.post("/api/scan-sources/:id/run", async (request) =>
    runScan(core, core.scanSources.get(idParams.parse(request.params).id), deps),
  );
}
