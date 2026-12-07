import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";

const TOKEN = "t";
let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;

const call = (opts: InjectOptions) =>
  app.inject({ ...opts, headers: { authorization: `Bearer ${TOKEN}`, ...opts.headers } });

beforeEach(async () => {
  core = createTestCore();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore() });
});

afterEach(async () => {
  await app.close();
  core.cleanup();
});

describe("profile routes", () => {
  it("patches the profile as a web edit (locks the field)", async () => {
    const res = await call({ method: "PATCH", url: "/api/profile", payload: { firstName: "Ada" } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      profile: { firstName: "Ada" },
      lockedFields: ["firstName"],
      changed: ["firstName"],
    });

    const unlocked = await call({ method: "POST", url: "/api/profile/unlock", payload: { fields: ["firstName"] } });
    expect(unlocked.json().lockedFields).toEqual([]);
  });

  it("returns 400 with issues for invalid input", async () => {
    const res = await call({ method: "PATCH", url: "/api/profile", payload: { email: "nope" } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "validation_failed" });
    expect(res.json().issues[0].path).toEqual(["email"]);
  });

  it("supports item CRUD and rejects unknown kinds", async () => {
    const created = await call({
      method: "POST",
      url: "/api/items/education",
      payload: { school: "MIT", degree: "BSc" },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json();

    const patched = await call({ method: "PATCH", url: `/api/items/education/${id}`, payload: { gpa: "4.0" } });
    expect(patched.json().data).toMatchObject({ school: "MIT", gpa: "4.0" });

    expect((await call({ url: "/api/items/education" })).json()).toHaveLength(1);
    expect((await call({ method: "DELETE", url: `/api/items/education/${id}` })).statusCode).toBe(204);
    expect((await call({ method: "DELETE", url: `/api/items/education/${id}` })).statusCode).toBe(404);
    expect((await call({ url: "/api/items/hobbies" })).statusCode).toBe(400);
  });
});

describe("answer routes", () => {
  it("creates then upserts", async () => {
    const payload = { question: "Years of experience with Go?", answer: 5, answerType: "number" };
    expect((await call({ method: "POST", url: "/api/answers", payload })).statusCode).toBe(201);
    const again = await call({ method: "POST", url: "/api/answers", payload: { ...payload, answer: 6 } });
    expect(again.statusCode).toBe(200);
    expect((await call({ url: "/api/answers?q=Go" })).json()).toMatchObject([{ answer: 6 }]);
  });
});

describe("settings routes", () => {
  it("reads defaults and merges partial updates", async () => {
    expect((await call({ url: "/api/eeo" })).json().optIn).toBe(false);
    const res = await call({ method: "PUT", url: "/api/preferences", payload: { locations: ["Berlin"] } });
    expect(res.json()).toMatchObject({ locations: ["Berlin"], dailyApplicationCap: 25 });
    expect((await call({ url: "/api/change-log?entity=preferences" })).json()).toHaveLength(1);

    await call({ method: "PUT", url: "/api/preferences", payload: { dailyApplicationCap: 5 } });
    const after = await call({ method: "PUT", url: "/api/preferences", payload: { minSalary: 100000 } });
    expect(after.json()).toMatchObject({ locations: ["Berlin"], dailyApplicationCap: 5, minSalary: 100000 });
  });

  it("does not expose a way to disable submit confirmation", async () => {
    const res = await call({ method: "PUT", url: "/api/settings", payload: { confirmBeforeSubmit: false } });
    expect(res.json()).not.toHaveProperty("confirmBeforeSubmit");
  });
});

describe("document routes", () => {
  function multipart(filename: string, type: string, content: string, kind?: string) {
    const boundary = "----aja";
    const parts = [];
    if (kind) parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\n${kind}\r\n`);
    parts.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n${content}\r\n`,
    );
    parts.push(`--${boundary}--\r\n`);
    return { payload: parts.join(""), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
  }

  it("uploads, lists, downloads and deletes", async () => {
    const upload = await call({
      method: "POST",
      url: "/api/documents",
      ...multipart("cv.txt", "text/plain", "Ada CV"),
    });
    expect(upload.statusCode).toBe(201);
    const doc = upload.json();
    expect(doc).toMatchObject({ kind: "resume", filename: "cv.txt", isDefault: true, hasParsedText: false });
    expect(doc).not.toHaveProperty("storagePath");

    const file = await call({ url: `/api/documents/${doc.id}/file` });
    expect(file.body).toBe("Ada CV");
    expect(file.headers["content-type"]).toContain("text/plain");

    expect((await call({ method: "DELETE", url: `/api/documents/${doc.id}` })).statusCode).toBe(204);
    expect((await call({ url: "/api/documents" })).json()).toEqual([]);
  });

  it("rejects unsupported file types", async () => {
    const res = await call({ method: "POST", url: "/api/documents", ...multipart("a.png", "image/png", "x") });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_document");
  });
});

describe("mcp setup route", () => {
  it("returns client snippets with the token", async () => {
    const res = await call({ url: "/api/mcp/setup" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const claudeCode = body.clients.find((c: { id: string }) => c.id === "claude-code");
    expect(claudeCode.snippet).toContain("Authorization: Bearer t");
  });

  it("is not readable without auth", async () => {
    expect((await app.inject({ url: "/api/mcp/setup" })).statusCode).toBe(401);
  });
});
