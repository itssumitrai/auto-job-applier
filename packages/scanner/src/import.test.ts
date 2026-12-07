import { createTestCore } from "@aja/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enrich } from "./enrich.ts";
import { fakeFetch } from "./fake-fetch.ts";
import { startImport } from "./import.ts";
import { normalizeUrl } from "./urls.ts";

const LEVER_ID = "ad208490-4052-4f91-a57e-433f2d1e484b";
const ASHBY_ID = "7458d4e9-da2e-47bd-98cb-adfda43d42b2";

/** Shapes taken from the real public APIs (Greenhouse v1, Lever v0, Ashby posting-api). */
const routes = {
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs/123": {
    json: {
      id: 123,
      title: "Backend Engineer",
      company_name: "Acme",
      location: { name: "New York, NY" },
      content: "&lt;p&gt;Build &amp;amp; ship.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Go&lt;/li&gt;&lt;/ul&gt;",
      absolute_url: "https://job-boards.greenhouse.io/acme/jobs/123",
    },
  },
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs/999": { status: 404, json: { status: 404 } },
  [`https://api.lever.co/v0/postings/leverdemo/${LEVER_ID}`]: {
    json: {
      id: LEVER_ID,
      text: "Customer Success Manager",
      categories: { location: "Toronto", commitment: "Full time" },
      workplaceType: "hybrid",
      salaryRange: { min: 85000, max: 175000, currency: "USD", interval: "per-year-salary" },
      descriptionPlain: "Help customers.",
      hostedUrl: `https://jobs.lever.co/leverdemo/${LEVER_ID}`,
      applyUrl: `https://jobs.lever.co/leverdemo/${LEVER_ID}/apply`,
    },
  },
  "https://api.ashbyhq.com/posting-api/job-board/Ashby": {
    json: {
      jobs: [
        {
          id: ASHBY_ID,
          title: "Engineering Manager - EU",
          location: "Remote - European Union",
          isRemote: true,
          descriptionPlain: "Lead a team.",
          applyUrl: `https://jobs.ashbyhq.com/Ashby/${ASHBY_ID}/application`,
        },
      ],
    },
  },
  "https://careers.globex.com/jobs/7": {
    html: `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Globex"},{"@type":"JobPosting","title":"Data Analyst","hiringOrganization":{"@type":"Organization","name":"Globex"},"jobLocation":{"@type":"Place","address":{"addressLocality":"Austin","addressRegion":"TX","addressCountry":"US"}},"description":"&lt;p&gt;Analyze data&lt;/p&gt;","validThrough":"2099-01-01"}]}</script></head></html>`,
  },
  "https://careers.globex.com/jobs/old": {
    html: `<script type="application/ld+json">{"@type":"JobPosting","title":"Old","validThrough":"2020-01-01"}</script>`,
  },
  "https://spa.example.com/careers/1": { html: "<div id=root></div>" },
};

let core: ReturnType<typeof createTestCore>;
beforeEach(() => {
  core = createTestCore();
});
afterEach(() => core.cleanup());

describe("enrich", () => {
  it("reads Greenhouse, Lever, Ashby and JSON-LD details", async () => {
    const { fetch } = fakeFetch(routes);
    const gh = await enrich(normalizeUrl("https://boards.greenhouse.io/acme/jobs/123"), fetch);
    expect(gh).toMatchObject({
      status: "ok",
      details: {
        title: "Backend Engineer",
        company: "Acme",
        location: "New York, NY",
        description: "Build & ship.\n• Go",
      },
    });
    const lever = await enrich(normalizeUrl(`https://jobs.lever.co/leverdemo/${LEVER_ID}`), fetch);
    expect(lever).toMatchObject({
      details: { title: "Customer Success Manager", salaryText: "85000–175000 USD per year salary", remote: false },
    });
    const ashby = await enrich(normalizeUrl(`https://jobs.ashbyhq.com/Ashby/${ASHBY_ID}`), fetch);
    expect(ashby).toMatchObject({ details: { title: "Engineering Manager - EU", remote: true } });
    const page = await enrich(normalizeUrl("https://careers.globex.com/jobs/7"), fetch);
    expect(page).toMatchObject({
      details: { title: "Data Analyst", company: "Globex", location: "Austin, TX, US", description: "Analyze data" },
    });
  });

  it("explains closed, unreachable and script-only pages", async () => {
    const { fetch } = fakeFetch(routes);
    expect((await enrich(normalizeUrl("https://careers.globex.com/jobs/old"), fetch)).status).toBe("closed");
    expect((await enrich(normalizeUrl("https://spa.example.com/careers/1"), fetch)).status).toBe("needs_browser");
    expect(await enrich(normalizeUrl("https://dead.example.com/job"), fetch)).toMatchObject({
      status: "invalid",
      reason: expect.stringContaining("Unreachable"),
    });
  });
});

describe("startImport", () => {
  it("turns a messy paste into a correct review table", async () => {
    core.jobs.add(
      {
        source: "manual",
        listingUrl: "https://careers.globex.com/jobs/7",
        canonicalUrl: "https://careers.globex.com/jobs/7",
      },
      { source: "web" },
    );
    const { fetch } = fakeFetch(routes);
    const text = `Referrals from Sam:
      https://boards.greenhouse.io/acme/jobs/123?gh_src=sam
      https://job-boards.greenhouse.io/acme/jobs/123
      https://boards.greenhouse.io/acme/jobs/999
      https://jobs.lever.co/leverdemo/${LEVER_ID}/apply?lever-source=LinkedIn
      https://jobs.ashbyhq.com/Ashby/${ASHBY_ID}
      https://jobs.lever.co/acme
      https://careers.globex.com/jobs/7?utm_source=x
      https://www.linkedin.com/jobs/view/4012345678/?trk=abc
      https://dead.example.com/job
      https://spa.example.com/careers/1`;

    const { batch, done } = startImport(
      core,
      { text, label: "Referrals", priority: 2, queue: true },
      { fetch },
      { source: "web" },
    );
    expect(batch.items).toHaveLength(10);
    const result = await done;

    expect(result.status).toBe("done");
    expect(result.items.map((i) => [i.outcome, i.ats])).toEqual([
      ["ready", "greenhouse"],
      ["duplicate", "greenhouse"],
      ["closed", "greenhouse"],
      ["ready", "lever"],
      ["ready", "ashby"],
      ["job_board", "lever"],
      ["duplicate", null],
      ["needs_browser", "linkedin"],
      ["invalid", null],
      ["needs_browser", null],
    ]);

    const jobs = core.jobs.list({ batchId: batch.id });
    expect(jobs).toHaveLength(5);
    // Ready jobs go straight to the queue when asked; ones still needing the browser wait for review.
    expect(Object.fromEntries(jobs.map((j) => [j.canonicalUrl, j.status]))).toMatchObject({
      "https://job-boards.greenhouse.io/acme/jobs/123": "queued",
      "https://www.linkedin.com/jobs/view/4012345678": "discovered",
    });
    expect(jobs.every((j) => j.priority === 2)).toBe(true);
  });

  it("refuses input without links", () => {
    const { fetch } = fakeFetch({});
    expect(() => startImport(core, { text: "no links here" }, { fetch }, { source: "web" })).toThrow("No links");
  });
});
