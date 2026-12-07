import { preferencesSchema } from "@aja/core";
import { createTestCore } from "@aja/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeFetch } from "./fake-fetch.ts";
import { boardFromUrl, createScanScheduler, runScan } from "./scan.ts";
import { scoreJob } from "./score.ts";

const prefs = preferencesSchema.parse({
  targetTitles: ["Backend Engineer"],
  keywords: ["Go", "Postgres"],
  excludeKeywords: ["clearance"],
  excludeCompanies: ["Initech"],
  locations: ["New York"],
  workplaceTypes: ["remote"],
  seniority: ["senior"],
  dailyApplicationCap: 2,
});

const posting = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  company: "Acme",
  location: "New York, NY",
  remote: null,
  description: null,
  ...extra,
});

describe("scoreJob", () => {
  it("rewards title, keywords, location and seniority, with reasons", () => {
    const strong = scoreJob(posting("Senior Backend Engineer", { description: "We use Go and Postgres." }), prefs);
    expect(strong.score).toBe(45 + 12 + 25 + 10);
    expect(strong.reasons).toEqual([
      'Title matches "Backend Engineer"',
      "Mentions Go, Postgres",
      "In New York",
      "senior level",
    ]);
  });

  it("penalizes unwanted levels and unknown locations", () => {
    const weak = scoreJob(posting("Backend Engineering Intern", { location: "Berlin" }), prefs);
    expect(weak.score).toBe(0);
    expect(weak.reasons).toContain('Location "Berlin" isn\'t one of yours');
  });

  it("counts remote when the user wants remote", () => {
    expect(scoreJob(posting("Backend Engineer", { location: "Remote - US" }), prefs).reasons).toContain("Remote");
  });

  it("excludes companies and keywords outright", () => {
    expect(scoreJob(posting("Backend Engineer", { company: "Initech LLC" }), prefs).excluded).toContain("Initech");
    expect(
      scoreJob(posting("Backend Engineer", { description: "Requires security clearance" }), prefs).excluded,
    ).toContain("clearance");
  });
});

const board = {
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true": {
    json: {
      jobs: [
        {
          id: 1,
          title: "Senior Backend Engineer",
          company_name: "Acme",
          location: { name: "New York, NY" },
          content: "Go, Postgres",
          absolute_url: "https://acme.com/careers?gh_jid=1",
        },
        {
          id: 2,
          title: "Backend Engineer",
          company_name: "Acme",
          location: { name: "Remote" },
          content: "Go",
          absolute_url: "https://acme.com/careers?gh_jid=2",
        },
        {
          id: 3,
          title: "Senior Backend Engineer, Payments",
          company_name: "Acme",
          location: { name: "New York" },
          content: "Go Postgres",
          absolute_url: "https://acme.com/careers?gh_jid=3",
        },
        { id: 4, title: "Account Executive", company_name: "Acme", location: { name: "London" }, content: "Sales" },
        {
          id: 5,
          title: "Backend Engineer",
          company_name: "Acme",
          location: { name: "New York" },
          content: "Needs clearance",
        },
      ],
    },
  },
  "https://api.lever.co/v0/postings/nope?mode=json": { status: 404, json: {} },
};

let core: ReturnType<typeof createTestCore>;
beforeEach(() => {
  core = createTestCore();
});
afterEach(() => core.cleanup());

describe("runScan", () => {
  it("saves relevant postings, queues strong ones up to the daily cap, and skips known ones next time", async () => {
    core.settings.update("preferences", prefs, { source: "web" });
    const { scanSource } = core.scanSources.add({ type: "greenhouse_board", board: "acme" }, { source: "web" });
    const { fetch } = fakeFetch(board);

    const first = await runScan(core, scanSource, { fetch });
    expect(first).toEqual({ found: 5, added: 3, queued: 2, filtered: 2, error: null });
    const jobs = core.jobs.list();
    expect(jobs.map((j) => j.status).sort()).toEqual(["discovered", "queued", "queued"]);
    expect(jobs.every((j) => j.canonicalUrl.startsWith("https://job-boards.greenhouse.io/acme/jobs/"))).toBe(true);
    expect(jobs.find((j) => j.externalId === "1")).toMatchObject({
      source: "greenhouse",
      applyUrl: "https://acme.com/careers?gh_jid=1",
      score: 92,
      scoreReasons: expect.arrayContaining(['Title matches "Backend Engineer"']),
    });

    const second = await runScan(core, scanSource, { fetch });
    expect(second).toMatchObject({ found: 5, added: 0 });
    expect(core.scanSources.get(scanSource.id).lastResult).toEqual(second);
  });

  it("without preferences saves everything for review and queues nothing", async () => {
    const { scanSource } = core.scanSources.add({ type: "greenhouse_board", board: "acme" }, { source: "web" });
    const result = await runScan(core, scanSource, { fetch: fakeFetch(board).fetch });
    expect(result).toMatchObject({ added: 5, queued: 0, filtered: 0 });
  });

  it("records board errors instead of throwing", async () => {
    const { scanSource } = core.scanSources.add({ type: "lever_board", board: "nope" }, { source: "web" });
    expect((await runScan(core, scanSource, { fetch: fakeFetch(board).fetch })).error).toBe(
      "No Lever job board with that name",
    );
  });
});

describe("scheduler", () => {
  it("runs only sources that are due", async () => {
    const { scanSource } = core.scanSources.add({ type: "greenhouse_board", board: "acme" }, { source: "web" });
    core.scanSources.add({ type: "lever_board", board: "off", enabled: false }, { source: "web" });
    const { fetch, calls } = fakeFetch(board);
    const scheduler = createScanScheduler(core, { fetch });
    expect(await scheduler.runDue()).toHaveLength(1);
    expect(await scheduler.runDue()).toHaveLength(0);
    expect(calls).toHaveLength(1);
    expect(core.scanSources.due(new Date(Date.now() + 13 * 3_600_000)).map((s) => s.id)).toEqual([scanSource.id]);
  });
});

describe("boardFromUrl", () => {
  it("reads boards from board and posting links", () => {
    expect(boardFromUrl("https://boards.greenhouse.io/acme")).toEqual({ type: "greenhouse_board", board: "acme" });
    expect(boardFromUrl("https://jobs.lever.co/acme/123e4567-e89b-12d3-a456-426614174000")).toEqual({
      type: "lever_board",
      board: "acme",
    });
    expect(boardFromUrl("https://example.com/careers")).toBeNull();
    expect(boardFromUrl("not a url")).toBeNull();
  });
});
