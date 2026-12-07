import type { Core, LlmConnection } from "@aja/core";
import { listModels, PROVIDERS, providerSchema, type SecretStore, testConnection } from "@aja/llm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { LlmRuntime } from "../llm.ts";

const WEB = { source: "web" } as const;
const idParams = z.object({ id: z.string().min(1) });
const optionalUrl = z.url().nullable().optional();
const optionalKey = z.string().trim().min(1).nullable().optional();

const createBody = z.object({
  name: z.string().trim().min(1).optional(),
  provider: providerSchema,
  model: z.string().trim().min(1),
  baseUrl: optionalUrl,
  apiKey: optionalKey,
});

const updateBody = z.object({
  name: z.string().trim().min(1).optional(),
  model: z.string().trim().min(1).optional(),
  baseUrl: optionalUrl,
  /** `null` removes the stored key; omit to keep it. */
  apiKey: optionalKey,
});

const modelsBody = z.object({
  provider: providerSchema,
  baseUrl: optionalUrl,
  apiKey: optionalKey,
  /** Reuse the key stored for an existing connection. */
  connectionId: z.string().optional(),
});

/** API keys never leave the Hub; clients only learn whether one is stored. */
function toDto({ secretRef, ...connection }: LlmConnection) {
  return { ...connection, hasApiKey: secretRef !== null };
}

export function registerLlmRoutes(app: FastifyInstance, core: Core, secrets: SecretStore, runtime: LlmRuntime): void {
  app.get("/api/llm/providers", async () => PROVIDERS);

  app.get("/api/llm/connections", async () => core.llmConnections.list().map(toDto));

  app.post("/api/llm/connections", async (request, reply) => {
    const body = createBody.parse(request.body);
    let secretRef: string | null = null;
    if (body.apiKey) {
      secretRef = `llm:${crypto.randomUUID()}`;
      secrets.set(secretRef, body.apiKey);
    }
    const connection = core.llmConnections.create(
      {
        name: body.name ?? `${PROVIDERS[body.provider].label} · ${body.model}`,
        provider: body.provider,
        model: body.model,
        baseUrl: body.baseUrl ?? null,
        secretRef,
      },
      WEB,
    );
    return reply.code(201).send(toDto(connection));
  });

  app.patch("/api/llm/connections/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const { apiKey, ...patch } = updateBody.parse(request.body);
    const existing = core.llmConnections.get(id);
    let secretRef = existing.secretRef;
    if (apiKey === null && secretRef) {
      secrets.delete(secretRef);
      secretRef = null;
    } else if (apiKey) {
      secretRef ??= `llm:${crypto.randomUUID()}`;
      secrets.set(secretRef, apiKey);
    }
    return toDto(core.llmConnections.update(id, { ...patch, secretRef }, WEB));
  });

  app.post("/api/llm/connections/:id/default", async (request) =>
    toDto(core.llmConnections.setDefault(idParams.parse(request.params).id, WEB)),
  );

  app.post("/api/llm/connections/:id/test", async (request) => {
    const { id } = idParams.parse(request.params);
    const result = await testConnection(runtime.clientFor(core.llmConnections.get(id)));
    const connection = core.llmConnections.recordTest(id, { ok: result.ok, capabilities: result.capabilities });
    return { result, connection: toDto(connection) };
  });

  app.delete("/api/llm/connections/:id", async (request, reply) => {
    const removed = core.llmConnections.remove(idParams.parse(request.params).id, WEB);
    if (removed.secretRef) secrets.delete(removed.secretRef);
    return reply.code(204).send();
  });

  app.post("/api/llm/models", async (request, reply) => {
    const body = modelsBody.parse(request.body);
    let apiKey = body.apiKey ?? null;
    if (!apiKey && body.connectionId) {
      const ref = core.llmConnections.get(body.connectionId).secretRef;
      apiKey = ref ? secrets.get(ref) : null;
    }
    try {
      return { models: await listModels({ provider: body.provider, baseUrl: body.baseUrl ?? null, apiKey }) };
    } catch (error) {
      return reply.code(502).send({ error: "provider_error", message: (error as Error).message });
    }
  });
}
