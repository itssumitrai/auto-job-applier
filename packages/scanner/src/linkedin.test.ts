import { createTestCore } from "@aja/core/testing";
import type { MethodResult } from "@aja/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeFetch } from "./fake-fetch.ts";
import { type BrowserRequest, linkedinSearchUrl, resolveLinkedInApply } from "./linkedin.ts";
import { boardFromUrl, createScanScheduler, runScan } from "./scan.ts";

const SEARCH = "https://www.linkedin.com/jobs/search/?keywords=backend%20engineer&location=New%20York";
const noSleep = async () => undefined;
const { fetch } = fakeFetch({});

const card = (id: string, title: string, extra: Partial<MethodResult<"job_cards">["jobs"][number]> = {}) => ({
  externalId: id,
  url: `https://www.linkedin.com/jobs/view/${id}`,
  title,
  company: "Acme",
  location: "New York, NY",
  easyApply: false,
  ...extra,
});

/** A fake extension: serves result pages by `start`, records every command. */
function fakeBrowser(pages: MethodResult<"job_cards">[], apply?: MethodResult<"apply_target">) {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const urls = new Map<number, string>();
  let next = 1;
  const browser = (async (method: string, params: Record<string, unknown>) => {
    calls.push({ method, params });
    if (method === "open_tab") {
      urls.set(next, params.url as string);
      return { tabId: next++ };
    }
    if (method === "close_tab") return { ok: true };
    const url = new URL(urls.get(params.tabId as number) ?? "");
    if (method === "job_cards") return pages[Number(url.searchParams.get("start") ?? 0) / 25];
    if (method === "apply_target") return apply;
    throw new Error(`unexpected ${method}`);
  }) as BrowserRequest;
  return { browser, calls };
}

let core: ReturnType<typeof createTestCore>;
beforeEach(() => {
  core = createTestCore();
});
afterEach(() => core.cleanup());

describe("LinkedIn search URLs", () => {
  it("keeps the search and drops per-visit noise", () => {
    expect(
      linkedinSearchUrl("https://linkedin.com/jobs/search/?currentJobId=41&keywords=go&start=50&trk=x&f_WT=2"),
    ).toBe("https://www.linkedin.com/jobs/search/?f_WT=2&keywords=go");
    expect(boardFromUrl(`${SEARCH}&currentJobId=4100000001`)).toEqual({
      type: "linkedin_search",
      board: "https://www.linkedin.com/jobs/search/?keywords=backend+engineer&location=New+York",
    });
    expect(linkedinSearchUrl("https://www.linkedin.com/jobs/view/4100000001")).toBeNull();
  });
});

describe("LinkedIn scans", () => {
  const pages = [
    {
      jobs: [card("1", "Backend Engineer", { easyApply: true }), card("2", "Backend Engineer II")],
      unrendered: 0,
      hasNext: true,
    },
    { jobs: [card("3", "Senior Backend Engineer")], unrendered: 0, hasNext: true },
    { jobs: [card("4", "Never read")], unrendered: 0, hasNext: false },
  ];

  it("does nothing until the user opts in, and retries later instead of waiting a full interval", async () => {
    const { scanSource } = core.scanSources.add({ type: "linkedin_search", board: SEARCH }, { source: "web" });
    const { browser, calls } = fakeBrowser(pages);
    const result = await runScan(core, scanSource, { fetch, browser, sleep: noSleep });
    expect(result.error).toContain("turned off");
    expect(calls).toHaveLength(0);
    expect(core.scanSources.get(scanSource.id).lastRunAt).toBeNull();
    expect(await createScanScheduler(core, { fetch, browser, sleep: noSleep }).runDue()).toEqual([]);
  });

  it("reads up to the page cap in background tabs and saves the jobs", async () => {
    core.settings.update("app", { linkedinScanning: true, linkedinMaxPages: 2 }, { source: "web" });
    const { scanSource } = core.scanSources.add({ type: "linkedin_search", board: SEARCH }, { source: "web" });
    const { browser, calls } = fakeBrowser(pages);
    const result = await runScan(core, scanSource, { fetch, browser, sleep: noSleep });

    expect(result).toMatchObject({ found: 3, added: 3, error: null });
    const opened = calls.filter((c) => c.method === "open_tab");
    expect(opened.every((c) => c.params.active === false)).toBe(true);
    expect(opened.map((c) => new URL(c.params.url as string).searchParams.get("start"))).toEqual([null, "25"]);
    expect(calls.filter((c) => c.method === "close_tab")).toHaveLength(2);
    expect(
      core.jobs
        .list()
        .map((j) => [j.externalId, j.source, j.ats])
        .sort(),
    ).toEqual([
      ["1", "linkedin", "linkedin"],
      ["2", "linkedin", null],
      ["3", "linkedin", null],
    ]);
  });

  it("waits for the browser instead of failing when the extension isn't connected", async () => {
    core.settings.update("app", { linkedinScanning: true }, { source: "web" });
    const { scanSource } = core.scanSources.add({ type: "linkedin_search", board: SEARCH }, { source: "web" });
    const result = await runScan(core, scanSource, { fetch, sleep: noSleep });
    expect(result.error).toContain("isn't connected");
    expect(core.scanSources.due().map((s) => s.id)).toEqual([scanSource.id]);
  });
});

describe("resolveLinkedInApply", () => {
  function linkedinJob() {
    return core.jobs.add(
      {
        source: "linkedin",
        listingUrl: "https://www.linkedin.com/jobs/view/1",
        canonicalUrl: "https://www.linkedin.com/jobs/view/1",
      },
      { source: "web" },
    ).job;
  }

  it("saves the company's application page and its ATS", async () => {
    const job = linkedinJob();
    const { browser, calls } = fakeBrowser([], {
      kind: "external",
      url: "https://boards.greenhouse.io/acme/jobs/123?gh_src=linkedin",
    });
    expect(await resolveLinkedInApply(core, job.id, browser, noSleep)).toEqual({
      kind: "external",
      applyUrl: "https://boards.greenhouse.io/acme/jobs/123?gh_src=linkedin",
      ats: "greenhouse",
    });
    expect(core.jobs.get(job.id)).toMatchObject({ ats: "greenhouse", applyUrl: expect.stringContaining("greenhouse") });
    expect(calls.map((c) => c.method)).toEqual(["open_tab", "apply_target", "close_tab"]);
  });

  it("flags Easy Apply and reports when LinkedIn shows nothing", async () => {
    const job = linkedinJob();
    expect(
      (await resolveLinkedInApply(core, job.id, fakeBrowser([], { kind: "easy_apply", url: null }).browser, noSleep))
        .kind,
    ).toBe("easy_apply");
    expect(core.jobs.get(job.id).ats).toBe("linkedin");
    expect(
      (await resolveLinkedInApply(core, job.id, fakeBrowser([], { kind: "none", url: null }).browser, noSleep)).kind,
    ).toBe("none");
  });
});
