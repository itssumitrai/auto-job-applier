import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";

const TOKEN = "t";
const auth = { authorization: `Bearer ${TOKEN}` };
let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;
let client: Client;

async function call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  return JSON.parse((result.content as { text: string }[])[0]?.text ?? "null") as T;
}

beforeEach(async () => {
  core = createTestCore();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore() });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("not listening");
  client = new Client({ name: "t", version: "0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`), {
      requestInit: { headers: auth },
    }),
  );
});

afterEach(async () => {
  await client.close();
  await app.close();
  core.cleanup();
});

describe("unattended queue loop", () => {
  it("defers unknown questions, then the inbox answer re-queues the job and fills it next time", async () => {
    core.jobs.add(
      {
        source: "manual",
        listingUrl: "https://a.test/1",
        canonicalUrl: "https://a.test/1",
        title: "Engineer",
        company: "Acme",
        status: "queued",
      },
      { source: "web" },
    );

    // First pass: the LLM claims the job, can't answer a question, defers it.
    const next = await call<{ applicationId: string; job: { id: string; company: string } }>("queue_next");
    expect(next.job.company).toBe("Acme");
    await call("questions_defer", {
      question: "Years of Kubernetes experience?",
      fieldType: "text",
      jobId: next.job.id,
      company: "Acme",
    });
    await call("application_log", { applicationId: next.applicationId, status: "needs_input" });
    expect(await call("queue_next")).toMatchObject({ empty: true });

    // The user answers in the web inbox.
    const [question] = (await app.inject({ url: "/api/questions", headers: auth })).json();
    expect((await app.inject({ url: "/api/questions/count", headers: auth })).json()).toEqual({ open: 1 });
    const answered = await app.inject({
      method: "POST",
      url: `/api/questions/${question.id}/answer`,
      headers: auth,
      payload: { answer: "3" },
    });
    expect(answered.json()).toMatchObject({ requeuedJobIds: [next.job.id] });

    // Second pass: the job is back, and the answer is in the bank.
    expect((await call<{ job: { id: string } }>("queue_next")).job.id).toBe(next.job.id);
    const [match] = await call<{ answer: string; match: string }[]>("answers_search", {
      question: "Years of Kubernetes experience?",
    });
    expect(match).toMatchObject({ answer: "3", match: "exact" });
  });

  it("records submitted applications with what was filled", async () => {
    const { job } = core.jobs.add(
      { source: "manual", listingUrl: "https://a.test/2", canonicalUrl: "https://a.test/2" },
      { source: "web" },
    );
    const { applicationId } = await call<{ applicationId: string }>("application_start", { jobId: job.id });
    await call("application_log", {
      applicationId,
      status: "submitted",
      filledFields: [{ label: "Email", value: "a@b.c", source: "profile" }],
    });
    expect(core.jobs.get(job.id).status).toBe("submitted");
    expect(core.jobs.applications(job.id)[0]?.filledFields).toEqual([
      { label: "Email", value: "a@b.c", source: "profile" },
    ]);
  });

  it("offers the work-the-queue prompt in both modes", async () => {
    const unattended = await client.getPrompt({ name: "work-the-queue", arguments: { unattended: "yes", limit: "5" } });
    const text = (unattended.messages[0]?.content as { text: string } | undefined)?.text;
    expect(text).toContain("questions_defer");
    expect(text).toContain("at most 5 jobs");
    const attended = await client.getPrompt({ name: "work-the-queue", arguments: {} });
    expect((attended.messages[0]?.content as { text: string } | undefined)?.text).toContain("Ask the user in chat");
  });

  it("rejects company scope for questions without a company", async () => {
    const { question } = core.questions.defer({ question: "Anything?" }, { source: "mcp" });
    const res = await app.inject({
      method: "POST",
      url: `/api/questions/${question.id}/answer`,
      headers: auth,
      payload: { answer: "x", scope: "company" },
    });
    expect(res.statusCode).toBe(400);
  });
});
