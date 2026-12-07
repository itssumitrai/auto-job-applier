import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import { fakeFetch } from "@aja/scanner/testing";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";

const TOKEN = "t";
const auth = { authorization: `Bearer ${TOKEN}` };
let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;

const { fetch } = fakeFetch({
  "https://api.lever.co/v0/postings/acme?mode=json": {
    json: [
      {
        id: "a1",
        text: "Backend Engineer",
        categories: { location: "Remote" },
        hostedUrl: "https://jobs.lever.co/acme/a1",
      },
      { id: "a2", text: "Designer", categories: { location: "Paris" }, hostedUrl: "https://jobs.lever.co/acme/a2" },
    ],
  },
});

beforeEach(async () => {
  core = createTestCore();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore(), fetch });
});
afterEach(async () => {
  await app.close();
  core.cleanup();
});

describe("scan sources REST", () => {
  it("adds a board from a pasted link, scans it, and reports the result", async () => {
    const added = await app.inject({
      method: "POST",
      url: "/api/scan-sources",
      headers: auth,
      payload: { url: "https://jobs.lever.co/acme" },
    });
    expect(added.statusCode).toBe(201);
    expect(added.json()).toMatchObject({ type: "lever_board", board: "acme", enabled: true });

    const again = await app.inject({
      method: "POST",
      url: "/api/scan-sources",
      headers: auth,
      payload: { url: "https://jobs.lever.co/acme/123e4567-e89b-12d3-a456-426614174000" },
    });
    expect(again.statusCode).toBe(200);

    const run = await app.inject({ method: "POST", url: `/api/scan-sources/${added.json().id}/run`, headers: auth });
    expect(run.json()).toMatchObject({ found: 2, error: null });
    expect(
      core.jobs
        .list()
        .map((j) => j.canonicalUrl)
        .sort(),
    ).toEqual(["https://jobs.lever.co/acme/a1", "https://jobs.lever.co/acme/a2"]);
    const [listed] = (await app.inject({ url: "/api/scan-sources", headers: auth })).json();
    expect(listed.lastResult).toMatchObject({ found: 2 });
  });

  it("rejects links that aren't boards, and pauses and removes sources", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/api/scan-sources",
      headers: auth,
      payload: { url: "https://example.com/careers" },
    });
    expect(bad.json()).toMatchObject({ error: "not_a_board" });

    const { scanSource } = core.scanSources.add({ type: "ashby_board", board: "acme" }, { source: "web" });
    const paused = await app.inject({
      method: "PATCH",
      url: `/api/scan-sources/${scanSource.id}`,
      headers: auth,
      payload: { enabled: false },
    });
    expect(paused.json().enabled).toBe(false);
    expect(core.scanSources.due()).toHaveLength(0);
    const removed = await app.inject({ method: "DELETE", url: `/api/scan-sources/${scanSource.id}`, headers: auth });
    expect(removed.statusCode).toBe(204);
    expect(core.scanSources.list()).toHaveLength(0);
  });
});
