import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.ts";
import { CSRF_HEADER, TOKEN_COOKIE } from "./plugins/auth.ts";

const TOKEN = "test-token";
let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;

beforeEach(async () => {
  core = createTestCore();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore() });
  // A throwaway authenticated write route so the CSRF rule can be exercised before real routes exist.
  app.post("/api/echo", async () => ({ ok: true }));
});

afterEach(async () => {
  await app.close();
  core.cleanup();
});

describe("auth", () => {
  it("serves health without a token", async () => {
    const res = await app.inject({ url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
  });

  it("rejects non-loopback Host headers (DNS rebinding)", async () => {
    const res = await app.inject({ url: "/api/health", headers: { host: "evil.example:4319" } });
    expect(res.statusCode).toBe(403);
  });

  it("requires a token for API routes", async () => {
    expect((await app.inject({ method: "POST", url: "/api/echo" })).statusCode).toBe(401);
    const wrong = await app.inject({ method: "POST", url: "/api/echo", headers: { authorization: "Bearer nope" } });
    expect(wrong.statusCode).toBe(401);
  });

  it("accepts a Bearer token", async () => {
    const res = await app.inject({ method: "POST", url: "/api/echo", headers: { authorization: `Bearer ${TOKEN}` } });
    expect(res.statusCode).toBe(200);
  });

  it("requires the CSRF header for cookie-authenticated writes", async () => {
    const cookie = `${TOKEN_COOKIE}=${TOKEN}`;
    expect((await app.inject({ method: "POST", url: "/api/echo", headers: { cookie } })).statusCode).toBe(403);
    const ok = await app.inject({ method: "POST", url: "/api/echo", headers: { cookie, [CSRF_HEADER]: "1" } });
    expect(ok.statusCode).toBe(200);
  });
});

describe("events", () => {
  it("streams change events to SSE clients", async () => {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("no address");

    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${address.port}/api/events`, {
      headers: { authorization: `Bearer ${TOKEN}` },
      signal: controller.signal,
    });
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    const reader = res.body?.getReader();
    if (!reader) throw new Error("no body");
    const decoder = new TextDecoder();

    await reader.read(); // retry preamble
    core.profile.update({ firstName: "Ada" }, { source: "web" });

    let text = "";
    while (!text.includes("\n\n")) text += decoder.decode((await reader.read()).value);
    expect(text).toContain("event: change");
    expect(text).toContain('"entity":"profile"');
    controller.abort();
  });
});
