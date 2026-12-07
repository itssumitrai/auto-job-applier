import type { Core } from "@aja/core";
import type { Method, MethodParams, MethodResult } from "@aja/protocol";
import type { BoardJob, JobSourceConnector, ScanDeps } from "./connectors.ts";
import { normalizeUrl } from "./urls.ts";

/** Sends a command to the browser extension (the Hub's bridge). */
export type BrowserRequest = <M extends Method>(method: M, params: MethodParams<M>) => Promise<MethodResult<M>>;

/** A scan that couldn't start (e.g. Chrome is closed); it's retried on the next tick instead of waiting a full interval. */
export class RetryLaterError extends Error {
  readonly retryLater = true;
}

const PAGE_SIZE = 25;
const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A random human-ish pause in [min, max] ms. */
const jitter = (min: number, max: number) => min + Math.floor(Math.random() * (max - min));

/** The LinkedIn job search a pasted URL stands for, without per-visit noise (selected job, paging, tracking). */
export function linkedinSearchUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (
    !/(^|\.)linkedin\.com$/.test(url.hostname) ||
    !/^\/jobs\/(search|search-results|collections)\b/.test(url.pathname)
  ) {
    return null;
  }
  for (const param of [...url.searchParams.keys()]) {
    if (/^(currentJobId|start|trk|refId|trackingId|eBP|origin|originToLandingJobPostings)$/.test(param)) {
      url.searchParams.delete(param);
    }
  }
  url.hostname = "www.linkedin.com";
  url.hash = "";
  url.searchParams.sort();
  return url.toString();
}

async function withTab<T>(browser: BrowserRequest, url: string, work: (tabId: number) => Promise<T>): Promise<T> {
  const { tabId } = await browser("open_tab", { url, active: false });
  try {
    return await work(tabId);
  } finally {
    await browser("close_tab", { tabId }).catch(() => undefined);
  }
}

/**
 * Reads a saved LinkedIn search in the user's own signed-in browser: one background tab per result page, human
 * pacing between pages, and a small page cap. Read-only; it never clicks anything on search pages.
 */
export const linkedinSearch: JobSourceConnector = {
  type: "linkedin_search",
  async list(board, { browser, sleep = realSleep, maxPages = 2 }: ScanDeps) {
    if (!browser)
      throw new RetryLaterError("Chrome with the extension isn't connected; LinkedIn is read in your browser");
    const jobs = new Map<string, BoardJob>();
    for (let page = 0; page < maxPages; page++) {
      if (page > 0) await sleep(jitter(6_000, 15_000));
      const url = new URL(board);
      if (page > 0) url.searchParams.set("start", String(page * PAGE_SIZE));
      const cards = await withTab(browser, url.toString(), async (tabId) => {
        await sleep(jitter(2_000, 4_000));
        return browser("job_cards", { tabId });
      });
      for (const card of cards.jobs) {
        jobs.set(card.externalId, {
          externalId: card.externalId,
          canonicalUrl: card.url,
          title: card.title,
          company: card.company,
          location: card.location,
          remote: card.location && /\bremote\b/i.test(card.location) ? true : null,
          salaryText: null,
          description: null,
          applyUrl: null,
          ats: card.easyApply ? "linkedin" : null,
        });
      }
      if (!cards.hasNext || cards.jobs.length === 0) break;
    }
    return [...jobs.values()];
  },
};

/** Which ATS an apply URL belongs to (greenhouse, lever, workday, …), when recognizable. */
function atsOfUrl(url: string): string | null {
  try {
    const { kind } = normalizeUrl(url);
    return kind.kind === "linkedin_job" ? "linkedin" : kind.ats;
  } catch {
    return null;
  }
}

export type ApplyResolution =
  | { kind: "external"; applyUrl: string; ats: string | null }
  | { kind: "easy_apply"; applyUrl: string }
  | { kind: "none"; reason: string };

/**
 * Finds where a LinkedIn job is really applied to and saves it on the job: the company's own application page, or
 * LinkedIn Easy Apply. Opens the job page in a background tab; never applies.
 */
export async function resolveLinkedInApply(
  core: Core,
  jobId: string,
  browser: BrowserRequest,
  sleep: (ms: number) => Promise<void> = realSleep,
): Promise<ApplyResolution> {
  const job = core.jobs.get(jobId);
  if (job.source !== "linkedin" && !/linkedin\.com\/jobs\/view\//.test(job.canonicalUrl)) {
    return { kind: "none", reason: "Not a LinkedIn job; use its URL directly" };
  }
  const target = await withTab(browser, job.canonicalUrl, async (tabId) => {
    await sleep(jitter(1_500, 3_000));
    return browser("apply_target", { tabId });
  });
  const ctx = { source: "system" } as const;
  if (target.kind === "external" && target.url) {
    const ats = atsOfUrl(target.url);
    core.jobs.update(jobId, { applyUrl: target.url, ats }, ctx);
    return { kind: "external", applyUrl: target.url, ats };
  }
  if (target.kind === "easy_apply") {
    core.jobs.update(jobId, { applyUrl: job.canonicalUrl, ats: "linkedin" }, ctx);
    return { kind: "easy_apply", applyUrl: job.canonicalUrl };
  }
  return {
    kind: "none",
    reason: "LinkedIn didn't show where to apply; the job may be closed, or you may need to be signed in",
  };
}
