import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";

let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;
let webDir: string;

beforeEach(async () => {
  core = createTestCore();
  webDir = mkdtempSync(join(tmpdir(), "aja-web-"));
  mkdirSync(join(webDir, "assets"));
  writeFileSync(join(webDir, "index.html"), "<!doctype html><div id=root></div>");
  writeFileSync(join(webDir, "assets", "app.js"), "console.log(1)");
  app = await buildApp({ core, token: "tok", secrets: new MemorySecretStore(), webDir });
});

afterEach(async () => {
  await app.close();
  core.cleanup();
  rmSync(webDir, { recursive: true, force: true });
});

describe("web UI serving", () => {
  it("serves the SPA with an HttpOnly auth cookie on any page path", async () => {
    for (const url of ["/", "/profile", "/settings?x=1"]) {
      const res = await app.inject({ url });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain("<div id=root>");
      expect(res.headers["set-cookie"]).toBe("aja_token=tok; HttpOnly; SameSite=Strict; Path=/");
    }
  });

  it("serves assets and lets the cookie authenticate API reads", async () => {
    expect((await app.inject({ url: "/assets/app.js" })).body).toBe("console.log(1)");
    const res = await app.inject({ url: "/api/profile", headers: { cookie: "aja_token=tok" } });
    expect(res.statusCode).toBe(200);
  });

  it("keeps JSON 404s for unknown API routes", async () => {
    const res = await app.inject({ url: "/api/nope", headers: { authorization: "Bearer tok" } });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("not_found");
  });
});
