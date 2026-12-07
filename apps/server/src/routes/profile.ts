import { type Core, itemKindSchema, type ProfileField, profilePatchSchema, profileSchema } from "@aja/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const WEB = { source: "web" } as const;
const profileFieldSchema = z.enum(Object.keys(profileSchema.shape) as [ProfileField, ...ProfileField[]]);
const kindParams = z.object({ kind: itemKindSchema });
const itemParams = kindParams.extend({ id: z.string().min(1) });

export function registerProfileRoutes(app: FastifyInstance, core: Core): void {
  app.get("/api/profile", async () => core.profile.getState());

  app.patch("/api/profile", async (request) => {
    const result = core.profile.update(profilePatchSchema.parse(request.body), WEB);
    return { ...core.profile.getState(), changed: result.changed };
  });

  app.post("/api/profile/unlock", async (request) => {
    const { fields } = z.object({ fields: z.array(profileFieldSchema) }).parse(request.body);
    core.profile.unlock(fields);
    return core.profile.getState();
  });

  app.get("/api/items/:kind", async (request) => core.items.list(kindParams.parse(request.params).kind));

  app.post("/api/items/:kind", async (request, reply) => {
    const { kind } = kindParams.parse(request.params);
    return reply.code(201).send(core.items.create(kind, request.body, WEB));
  });

  app.put("/api/items/:kind/order", async (request) => {
    const { kind } = kindParams.parse(request.params);
    const { ids } = z.object({ ids: z.array(z.string()) }).parse(request.body);
    core.items.reorder(kind, ids, WEB);
    return core.items.list(kind);
  });

  app.patch("/api/items/:kind/:id", async (request) => {
    const { kind, id } = itemParams.parse(request.params);
    return core.items.update(kind, id, z.record(z.string(), z.unknown()).parse(request.body), WEB);
  });

  app.delete("/api/items/:kind/:id", async (request, reply) => {
    const { kind, id } = itemParams.parse(request.params);
    core.items.remove(kind, id, WEB);
    return reply.code(204).send();
  });
}
