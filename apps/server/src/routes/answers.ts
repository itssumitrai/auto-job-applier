import { answerInputSchema, answerPatchSchema, answerScopeSchema, type Core } from "@aja/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const WEB = { source: "web" } as const;
const idParams = z.object({ id: z.string().min(1) });
const listQuery = z.object({
  q: z.string().optional(),
  scope: answerScopeSchema.optional(),
  company: z.string().optional(),
  limit: z.coerce.number().int().positive().max(1000).optional(),
});

export function registerAnswerRoutes(app: FastifyInstance, core: Core): void {
  app.get("/api/answers", async (request) => core.answers.list(listQuery.parse(request.query)));

  app.post("/api/answers", async (request, reply) => {
    const result = core.answers.save(answerInputSchema.parse(request.body), WEB);
    return reply.code(result.created ? 201 : 200).send(result);
  });

  app.get("/api/answers/:id", async (request) => core.answers.get(idParams.parse(request.params).id));

  app.patch("/api/answers/:id", async (request) =>
    core.answers.update(idParams.parse(request.params).id, answerPatchSchema.parse(request.body), WEB),
  );

  app.delete("/api/answers/:id", async (request, reply) => {
    core.answers.remove(idParams.parse(request.params).id, WEB);
    return reply.code(204).send();
  });
}
