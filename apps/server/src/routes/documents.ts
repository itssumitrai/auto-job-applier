import { type Core, documentKindSchema, documentPatchSchema, MAX_DOCUMENT_BYTES } from "@aja/core";
import multipart from "@fastify/multipart";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const WEB = { source: "web" } as const;
const idParams = z.object({ id: z.string().min(1) });
const listQuery = z.object({ kind: documentKindSchema.optional() });

/** Hides the on-disk path from clients. */
function toDto({ storagePath: _path, parsedText, ...doc }: ReturnType<Core["documents"]["get"]>) {
  return { ...doc, hasParsedText: parsedText !== null };
}

export async function registerDocumentRoutes(app: FastifyInstance, core: Core): Promise<void> {
  await app.register(multipart, { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } });

  app.get("/api/documents", async (request) => core.documents.list(listQuery.parse(request.query).kind).map(toDto));

  /** multipart/form-data with a `file` part and an optional `kind` field (default `resume`). */
  app.post("/api/documents", async (request, reply) => {
    const file = await request.file();
    if (!file) return reply.code(400).send({ error: "bad_request", message: "Missing file" });
    const content = await file.toBuffer();
    const kindField = file.fields.kind;
    const rawKind = kindField && "value" in kindField ? kindField.value : undefined;
    const kind = documentKindSchema.parse(rawKind ?? "resume");
    const doc = core.documents.add({ kind, filename: file.filename, mimeType: file.mimetype, content }, WEB);
    return reply.code(201).send(toDto(doc));
  });

  app.get("/api/documents/:id", async (request) => toDto(core.documents.get(idParams.parse(request.params).id)));

  app.get("/api/documents/:id/file", async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const doc = core.documents.get(id);
    return reply
      .header("content-type", doc.mimeType)
      .header("content-disposition", `inline; filename="${encodeURIComponent(doc.filename)}"`)
      .send(core.documents.readContent(id));
  });

  app.patch("/api/documents/:id", async (request) =>
    toDto(core.documents.update(idParams.parse(request.params).id, documentPatchSchema.parse(request.body), WEB)),
  );

  app.delete("/api/documents/:id", async (request, reply) => {
    core.documents.remove(idParams.parse(request.params).id, WEB);
    return reply.code(204).send();
  });
}
