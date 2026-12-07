import { appSettingsSchema, type Core, eeoSchema, patchSchemaOf, preferencesSchema, type SettingsKey } from "@aja/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const WEB = { source: "web" } as const;

/** Singleton documents exposed as GET/PUT pairs; PUT takes a partial and merges. */
const singletons: Record<string, { key: SettingsKey; patch: z.ZodType }> = {
  "/api/preferences": { key: "preferences", patch: patchSchemaOf(preferencesSchema) },
  "/api/settings": { key: "app", patch: patchSchemaOf(appSettingsSchema) },
  "/api/eeo": { key: "eeo", patch: patchSchemaOf(eeoSchema) },
};

const changeLogQuery = z.object({
  entity: z.string().optional(),
  entityId: z.string().optional(),
  limit: z.coerce.number().int().positive().max(1000).optional(),
});

export function registerSettingsRoutes(app: FastifyInstance, core: Core): void {
  for (const [path, { key, patch }] of Object.entries(singletons)) {
    app.get(path, async () => core.settings.get(key));
    app.put(path, async (request) => core.settings.update(key, patch.parse(request.body) as never, WEB));
  }

  app.get("/api/change-log", async (request) => core.changeLog.list(changeLogQuery.parse(request.query)));
}
