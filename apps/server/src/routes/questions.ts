import { type Core, questionAnswerSchema } from "@aja/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const WEB = { source: "web" } as const;
const idParams = z.object({ id: z.string().min(1) });
const listQuery = z.object({ status: z.enum(["open", "answered", "dismissed"]).optional() });

export function registerQuestionRoutes(app: FastifyInstance, core: Core): void {
  app.get("/api/questions", async (request) => core.questions.list(listQuery.parse(request.query).status));

  app.get("/api/questions/count", async () => ({ open: core.questions.countOpen() }));

  app.post("/api/questions/:id/answer", async (request) =>
    core.questions.answer(idParams.parse(request.params).id, questionAnswerSchema.parse(request.body), WEB),
  );

  app.post("/api/questions/:id/dismiss", async (request) =>
    core.questions.dismiss(idParams.parse(request.params).id, WEB),
  );
}
