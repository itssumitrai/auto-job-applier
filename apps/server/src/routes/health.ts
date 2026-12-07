import type { FastifyInstance } from "fastify";

export const HUB_VERSION = "0.0.0";

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get("/api/health", async () => ({ ok: true, name: "auto-job-applier-hub", version: HUB_VERSION }));
}
