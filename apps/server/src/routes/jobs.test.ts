import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import { fakeFetch } from "@aja/scanner/testing";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";

const TOKEN = "t";
const auth = { authorization: `Bearer ${TOKEN}` };
let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;

const { fetch } = fakeFetch({
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs/1": {
    json: { title: "Engineer", company_name: "Acme", location: { name: "Remote" }, content: "Build" },
  },
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs/2": { status: 404, json: {} },
});

beforeEach(async () => {
  core = createTestCore();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore(), fetch });
});
afterEach(async () => {
  await app.close();
  core.cleanup();
});

async function waitForBatch(id: string) {
  for (let i = 0; i < 50; i++) {
    const batch = (await app.inject({ url: `/api/jobs/imports/${id}`, headers: auth })).json();
    if (batch.status === "done") return batch;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("import never finished");
}

describe("jobs REST", () => {
  it("imports links in the background and reports each outcome", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/jobs/import",
      headers: auth,
      payload: {
        text: "https://boards.greenhouse.io/acme/jobs/1\nhttps://boards.greenhouse.io/acme/jobs/2",
        label: "Dec",
      },
    });
    expect(res.statusCode).toBe(202);
    const batch = await waitForBatch(res.json().id);
    expect(batch.items.map((i: { outcome: string }) => i.outcome)).toEqual(["ready", "closed"]);
    expect(batch.counts).toEqual({ discovered: 1 });

    const [job] = (await app.inject({ url: "/api/jobs?status=discovered", headers: auth })).json();
    expect(job).toMatchObject({ title: "Engineer", company: "Acme", importBatchId: batch.id });

    const queued = await app.inject({
      method: "POST",
      url: "/api/jobs/bulk-status",
      headers: auth,
      payload: { ids: [job.id], status: "queued" },
    });
    expect(queued.json()[0].status).toBe("queued");
    expect((await app.inject({ url: `/api/jobs/${job.id}`, headers: auth })).json()).toMatchObject({
      status: "queued",
      applications: [],
    });
  });

  it("rejects text without links", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/jobs/import",
      headers: auth,
      payload: { text: "hello" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("no_links");
  });

  it("validates status filters", async () => {
    expect((await app.inject({ url: "/api/jobs?status=bogus", headers: auth })).statusCode).toBe(400);
  });
});

describe("jobs MCP tools", () => {
  it("adds links, waits for the outcome and lists the jobs", async () => {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("not listening");
    const client = new Client({ name: "t", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`), {
        requestInit: { headers: auth },
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      return JSON.parse((result.content as { text: string }[])[0]?.text ?? "null");
    };

    const added = await call("jobs_add", { urls: ["https://boards.greenhouse.io/acme/jobs/1?gh_src=x"], queue: true });
    expect(added).toMatchObject({
      status: "done",
      byOutcome: { ready: 1 },
      items: [{ outcome: "ready", ats: "greenhouse" }],
    });
    const listed = await call("jobs_list", { status: ["queued"] });
    expect(listed.jobs).toEqual([expect.objectContaining({ title: "Engineer", status: "queued" })]);
    expect(core.changeLog.list({ entity: "job" })[0]?.source).toBe("mcp");
    await client.close();
  });
});
