import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";

const TOKEN = "t";
let core: ReturnType<typeof createTestCore>;
let secrets: MemorySecretStore;
let app: FastifyInstance;

const call = (opts: InjectOptions) =>
  app.inject({ ...opts, headers: { authorization: `Bearer ${TOKEN}`, ...opts.headers } });

beforeEach(async () => {
  core = createTestCore();
  secrets = new MemorySecretStore();
  app = await buildApp({ core, token: TOKEN, secrets });
});

afterEach(async () => {
  await app.close();
  core.cleanup();
});

describe("llm connection routes", () => {
  it("keeps API keys in the secret store and out of responses", async () => {
    const res = await call({
      method: "POST",
      url: "/api/llm/connections",
      payload: { provider: "anthropic", model: "claude-sonnet-5-5", apiKey: "sk-secret" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.body).not.toContain("sk-secret");
    const created = res.json();
    expect(created).toMatchObject({ name: "Anthropic · claude-sonnet-5-5", hasApiKey: true, isDefault: true });
    expect(created).not.toHaveProperty("secretRef");
    const ref = core.llmConnections.get(created.id).secretRef ?? "";
    expect(secrets.get(ref)).toBe("sk-secret");

    const cleared = await call({
      method: "PATCH",
      url: `/api/llm/connections/${created.id}`,
      payload: { apiKey: null },
    });
    expect(cleared.json().hasApiKey).toBe(false);
    expect(secrets.get(ref)).toBeNull();
  });

  it("deletes the stored key with the connection", async () => {
    const { id } = (
      await call({
        method: "POST",
        url: "/api/llm/connections",
        payload: { provider: "openai", model: "m", apiKey: "k" },
      })
    ).json();
    const ref = core.llmConnections.get(id).secretRef ?? "";
    expect((await call({ method: "DELETE", url: `/api/llm/connections/${id}` })).statusCode).toBe(204);
    expect(secrets.get(ref)).toBeNull();
  });

  it("validates providers", async () => {
    const res = await call({ method: "POST", url: "/api/llm/connections", payload: { provider: "acme", model: "m" } });
    expect(res.statusCode).toBe(400);
  });

  it("lists providers", async () => {
    const res = await call({ url: "/api/llm/providers" });
    expect(Object.keys(res.json())).toContain("ollama");
  });
});

describe("resume routes", () => {
  const resumeText =
    "Ada Lovelace\nada@example.com · linkedin.com/in/ada\n\nEXPERIENCE\nEngineer at Analytical Engines";

  it("parses without an LLM, then applies the reviewed selection", async () => {
    const doc = core.documents.add(
      { kind: "resume", filename: "cv.txt", mimeType: "text/plain", content: Buffer.from(resumeText) },
      { source: "web" },
    );
    const parsed = await call({ method: "POST", url: `/api/documents/${doc.id}/parse` });
    expect(parsed.statusCode).toBe(200);
    const body = parsed.json();
    expect(body).toMatchObject({ method: "heuristic", llmConnection: null, warning: null });
    expect(body.plan.profile.map((p: { field: string }) => p.field).sort()).toEqual([
      "email",
      "firstName",
      "lastName",
      "links",
    ]);
    expect(core.documents.get(doc.id).parsedText).toContain("Ada Lovelace");
    expect(core.profile.get().email).toBeNull();

    const applied = await call({
      method: "POST",
      url: "/api/resume-import/apply",
      payload: { import: body.import, selection: { profileFields: ["email", "links"], items: {} } },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().changedFields.sort()).toEqual(["email", "links"]);
    expect(core.profile.get()).toMatchObject({ email: "ada@example.com", firstName: null });
    expect(core.changeLog.list({ entity: "profile" }).every((e) => e.source === "resume_import")).toBe(true);
  });

  it("falls back to heuristics with a warning when the LLM is unreachable", async () => {
    await call({
      method: "POST",
      url: "/api/llm/connections",
      payload: { provider: "ollama", model: "x", baseUrl: "http://127.0.0.1:9/v1" },
    });
    const doc = core.documents.add(
      { kind: "resume", filename: "cv.txt", mimeType: "text/plain", content: Buffer.from(resumeText) },
      { source: "web" },
    );
    const res = await call({ method: "POST", url: `/api/documents/${doc.id}/parse` });
    expect(res.json()).toMatchObject({ method: "heuristic", llmConnection: { name: "Ollama (local) · x" } });
    expect(res.json().warning).toContain("connected LLM failed");
  }, 30_000);
});
