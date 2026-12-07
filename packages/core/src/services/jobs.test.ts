import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { JobInput } from "../schemas/jobs.ts";
import { createTestCore } from "../testing.ts";

const WEB = { source: "web" } as const;
const MCP = { source: "mcp" } as const;
let core: ReturnType<typeof createTestCore>;

beforeEach(() => {
  core = createTestCore();
});
afterEach(() => core.cleanup());

const job = (url: string, extra: Partial<JobInput> = {}): JobInput => ({
  source: "manual",
  listingUrl: url,
  canonicalUrl: url,
  ...extra,
});

describe("jobs", () => {
  it("returns the existing job for a known URL instead of adding it twice", () => {
    const first = core.jobs.add(job("https://jobs.lever.co/acme/1"), WEB);
    const again = core.jobs.add(job("https://jobs.lever.co/acme/1"), WEB);
    expect(first.created).toBe(true);
    expect(again).toMatchObject({ created: false, job: { id: first.job.id } });
    expect(core.jobs.list()).toHaveLength(1);
  });

  it("keeps the same job under another URL but marks it a duplicate", () => {
    const original = core.jobs.add(
      job("https://boards.greenhouse.io/acme/jobs/1", { company: "Acme, Inc.", title: "Engineer", location: "NYC" }),
      WEB,
    );
    const other = core.jobs.add(
      job("https://linkedin.com/jobs/view/9", { company: "ACME", title: "engineer", location: "nyc" }),
      WEB,
    );
    expect(other).toMatchObject({ created: true, job: { status: "duplicate", duplicateOf: original.job.id } });
    expect(core.jobs.counts()).toEqual({ discovered: 1, duplicate: 1 });
  });

  it("filters by status, batch and text", () => {
    const batch = core.jobs.createBatch("Referrals");
    core.jobs.add(
      job("https://a.test/1", { title: "Backend Engineer", importBatchId: batch.id, status: "queued" }),
      WEB,
    );
    core.jobs.add(job("https://a.test/2", { title: "Designer", company: "Pixel" }), WEB);
    expect(core.jobs.list({ status: ["queued"] }).map((j) => j.title)).toEqual(["Backend Engineer"]);
    expect(core.jobs.list({ batchId: batch.id })).toHaveLength(1);
    expect(core.jobs.list({ search: "pixel" }).map((j) => j.title)).toEqual(["Designer"]);
    expect(core.jobs.counts(batch.id)).toEqual({ queued: 1 });
  });

  it("logs status and title changes with their source", () => {
    const { job: j } = core.jobs.add(job("https://a.test/1", { title: "Eng" }), WEB);
    core.jobs.update(j.id, { title: "Engineer", status: "queued", userNotes: "referral" }, MCP);
    const fields = core.changeLog
      .list({ entity: "job", entityId: j.id })
      .filter((e) => e.action === "update")
      .map((e) => [e.field, e.newValue, e.source]);
    expect(fields).toEqual(
      expect.arrayContaining([
        ["title", "Engineer", "mcp"],
        ["status", "queued", "mcp"],
      ]),
    );
  });
});

describe("import batches", () => {
  it("tracks each link's outcome and completes when none are pending", () => {
    const batch = core.jobs.createBatch("Dec", ["https://a.test/1", "not a url"]);
    expect(batch).toMatchObject({ status: "processing", items: [{ outcome: "pending" }, { outcome: "pending" }] });
    core.jobs.updateBatchItem(batch.id, 0, { outcome: "ready", canonicalUrl: "https://a.test/1" });
    const done = core.jobs.updateBatchItem(batch.id, 1, { outcome: "invalid", reason: "Not a URL" });
    expect(done.status).toBe("done");
    expect(done.items.map((i) => i.outcome)).toEqual(["ready", "invalid"]);
  });
});

describe("queue", () => {
  it("claims by priority, then score, then age, and never hands out a job twice", () => {
    core.jobs.add(job("https://a.test/old", { status: "queued" }), WEB);
    const scored = core.jobs.add(job("https://a.test/scored", { status: "queued" }), WEB).job;
    core.jobs.update(scored.id, { score: 80 }, WEB);
    core.jobs.add(job("https://a.test/urgent", { status: "queued", priority: 5 }), WEB);
    core.jobs.add(job("https://a.test/not-queued"), WEB);

    const order = [1, 2, 3, 4].map(() => core.jobs.claimNext(MCP)?.job.canonicalUrl ?? null);
    expect(order).toEqual(["https://a.test/urgent", "https://a.test/scored", "https://a.test/old", null]);
    expect(core.jobs.counts()).toEqual({ in_progress: 3, discovered: 1 });
  });

  it("records how an application ended and moves the job along", () => {
    core.jobs.add(job("https://a.test/1", { status: "queued" }), WEB);
    const claimed = core.jobs.claimNext(MCP);
    if (!claimed) throw new Error("nothing claimed");
    core.jobs.finishApplication(
      claimed.application.id,
      { status: "submitted", filledFields: [{ label: "Email", value: "a@b.c", source: "profile" }] },
      MCP,
    );
    expect(core.jobs.get(claimed.job.id).status).toBe("submitted");
    expect(core.jobs.applications(claimed.job.id)[0]).toMatchObject({
      status: "submitted",
      filledFields: [{ label: "Email" }],
      finishedAt: expect.any(Date),
    });
  });

  it("reuses an open application when the user starts a job directly", () => {
    const { job: j } = core.jobs.add(job("https://a.test/1"), WEB);
    const first = core.jobs.startApplication(j.id, MCP);
    expect(core.jobs.startApplication(j.id, MCP).id).toBe(first.id);
    expect(core.jobs.get(j.id).status).toBe("in_progress");
  });
});
