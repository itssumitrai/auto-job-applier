import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readApplyTarget, readJobCards } from "./job-pages.ts";

/** Synthetic LinkedIn pages (fixtures/pages): structure only, no real data. */
function load(name: string) {
  const html = readFileSync(resolve(__dirname, `../../../../fixtures/pages/${name}`), "utf8");
  document.documentElement.innerHTML = html.replace(/^<!doctype html>/i, "");
  return document;
}

describe("readJobCards", () => {
  it("reads signed-in and signed-out cards, skipping unrendered ones", () => {
    const { jobs, unrendered, hasNext } = readJobCards(load("linkedin-search.html"));
    expect(jobs).toEqual([
      {
        externalId: "4100000001",
        url: "https://www.linkedin.com/jobs/view/4100000001",
        title: "Senior Backend Engineer",
        company: "Acme Robotics",
        location: "New York, NY (Hybrid)",
        easyApply: true,
      },
      {
        externalId: "4100000002",
        url: "https://www.linkedin.com/jobs/view/4100000002",
        title: "Platform Engineer",
        company: "Globex",
        location: "Remote",
        easyApply: false,
      },
      {
        externalId: "4100000004",
        url: "https://www.linkedin.com/jobs/view/4100000004",
        title: "Backend Engineer",
        company: "Initech",
        location: "Austin, TX",
        easyApply: false,
      },
    ]);
    expect(unrendered).toBe(1);
    expect(hasNext).toBe(true);
  });
});

describe("readApplyTarget", () => {
  it("finds the company apply URL embedded in a signed-in page", () => {
    expect(readApplyTarget(load("linkedin-job-external.html"))).toEqual({
      kind: "external",
      url: "https://boards.greenhouse.io/acme/jobs/123?gh_src=linkedin",
    });
  });

  it("decodes the signed-out offsite apply link", () => {
    expect(readApplyTarget(load("linkedin-job-guest.html"))).toEqual({
      kind: "external",
      url: "https://jobs.lever.co/initech/123e4567-e89b-12d3-a456-426614174000?source=LinkedIn",
    });
  });

  it("recognizes Easy Apply", () => {
    expect(readApplyTarget(load("linkedin-job-easy-apply.html")).kind).toBe("easy_apply");
  });

  it("falls back to clicking when the page doesn't say", () => {
    const doc = load("linkedin-job-external.html");
    doc.querySelector("code")?.remove();
    expect(readApplyTarget(doc).kind).toBe("external_click");
  });
});
