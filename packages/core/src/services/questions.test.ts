import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestCore } from "../testing.ts";

const MCP = { source: "mcp" } as const;
const WEB = { source: "web" } as const;
let core: ReturnType<typeof createTestCore>;

beforeEach(() => {
  core = createTestCore();
});
afterEach(() => core.cleanup());

function jobNeedingInput(url: string, company: string) {
  const { job } = core.jobs.add(
    { source: "manual", listingUrl: url, canonicalUrl: url, company, status: "queued" },
    WEB,
  );
  const claimed = core.jobs.claimNext(MCP);
  if (claimed?.job.id !== job.id) throw new Error("claim failed");
  core.jobs.finishApplication(claimed.application.id, { status: "needs_input" }, MCP);
  return job.id;
}

describe("pending questions", () => {
  it("records a question once per company", () => {
    const a = core.questions.defer({ question: "Years of Go experience?", company: "Acme" }, MCP);
    const b = core.questions.defer({ question: "years of go experience", company: "ACME Inc." }, MCP);
    const c = core.questions.defer({ question: "Years of Go experience?", company: "Globex" }, MCP);
    expect([a.created, b.created, c.created]).toEqual([true, false, true]);
    expect(core.questions.countOpen()).toBe(2);
  });

  it("saves a global answer, resolves the question everywhere, and re-queues waiting jobs", () => {
    const acme = jobNeedingInput("https://a.test/1", "Acme");
    const globex = jobNeedingInput("https://a.test/2", "Globex");
    const q1 = core.questions.defer({ question: "Years of Go experience?", jobId: acme, company: "Acme" }, MCP);
    core.questions.defer({ question: "Years of Go experience?", jobId: globex, company: "Globex" }, MCP);
    core.questions.defer({ question: "Portfolio password?", jobId: globex, company: "Globex" }, MCP);

    const result = core.questions.answer(q1.question.id, { answer: "5" }, WEB);
    expect(result.resolved).toHaveLength(2);
    // Globex still has an open question, so only Acme goes back to the queue.
    expect(result.requeuedJobIds).toEqual([acme]);
    expect(core.jobs.get(acme).status).toBe("queued");
    expect(core.jobs.get(globex).status).toBe("needs_input");
    expect(core.answers.findExact("Years of Go experience?")?.answer).toBe("5");
    expect(core.answers.list()[0]?.source).toBe("web");
  });

  it("keeps company answers to that company", () => {
    const q1 = core.questions.defer({ question: "Why do you want to work here?", company: "Acme" }, MCP);
    core.questions.defer({ question: "Why do you want to work here?", company: "Globex" }, MCP);
    const result = core.questions.answer(q1.question.id, { answer: "Engines!", scope: "company" }, WEB);
    expect(result.resolved).toEqual([q1.question.id]);
    expect(core.questions.list().map((q) => q.company)).toEqual(["Globex"]);
    expect(core.answers.findExact("Why do you want to work here?", "Acme")?.answer).toBe("Engines!");
  });

  it("dismissing the last open question re-queues the job", () => {
    const job = jobNeedingInput("https://a.test/1", "Acme");
    const q = core.questions.defer({ question: "Irrelevant?", jobId: job, company: "Acme" }, MCP);
    expect(core.questions.dismiss(q.question.id, WEB).requeuedJobIds).toEqual([job]);
    expect(core.questions.list("dismissed")).toHaveLength(1);
  });

  it("rejects company scope for questions without a company", () => {
    const q = core.questions.defer({ question: "Anything?" }, MCP);
    expect(() => core.questions.answer(q.question.id, { answer: "x", scope: "company" }, WEB)).toThrow("no company");
  });
});
