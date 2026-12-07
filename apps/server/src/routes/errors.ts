import { InvalidDocumentError, NotFoundError } from "@aja/core";
import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";

/** Maps domain errors to HTTP responses with a stable `{ error, message, issues? }` shape. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: "validation_failed", message: "Invalid input", issues: error.issues });
    }
    if (error instanceof NotFoundError) return reply.code(404).send({ error: "not_found", message: error.message });
    if (error instanceof InvalidDocumentError) {
      return reply.code(400).send({ error: "invalid_document", message: error.message });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: "bad_request", message: (error as Error).message });
    }
    request.log.error(error);
    return reply.code(500).send({ error: "internal", message: "Internal error" });
  });
}
