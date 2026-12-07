import type { ScanSourceType } from "@aja/core";
import { ashbyDetails, type Fetch, get, greenhouseDetails, type JobDetails, leverDetails } from "./enrich.ts";
import { type BrowserRequest, linkedinSearch } from "./linkedin.ts";

/** A posting listed on a board, with the canonical URL used for deduplication. */
export interface BoardJob extends JobDetails {
  externalId: string;
  canonicalUrl: string;
  /** Set when the posting says which system takes applications (e.g. `linkedin` for Easy Apply). */
  ats?: string | null;
}

/** What connectors may use. `browser` is the user's Chrome via the extension, absent when it isn't connected. */
export interface ScanDeps {
  fetch: Fetch;
  browser?: BrowserRequest;
  /** For pacing; tests pass one that returns immediately. */
  sleep?: (ms: number) => Promise<void>;
  /** LinkedIn result pages to read per scan. */
  maxPages?: number;
}

/** One kind of job source. New boards are added by implementing this and registering it in `connectors`. */
export interface JobSourceConnector {
  type: ScanSourceType;
  /** Every open posting on the board. Throws with a readable message on failure. */
  list(board: string, deps: ScanDeps): Promise<BoardJob[]>;
}

async function getJson(fetch: Fetch, url: string, what: string): Promise<unknown> {
  const res = await get(fetch, url, "application/json");
  if (res.status === 404) throw new Error(`No ${what} job board with that name`);
  if (!res.ok) throw new Error(`${what} answered ${res.status}`);
  return res.json();
}

export const connectors: Record<ScanSourceType, JobSourceConnector> = {
  greenhouse_board: {
    type: "greenhouse_board",
    async list(board, { fetch }) {
      const data = (await getJson(
        fetch,
        `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`,
        "Greenhouse",
      )) as {
        jobs?: Record<string, unknown>[];
      };
      return (data.jobs ?? []).map((j) => ({
        ...greenhouseDetails(j, board),
        externalId: String(j.id),
        // absolute_url may point at the company's own site; the board URL is the stable identity.
        canonicalUrl: `https://job-boards.greenhouse.io/${board}/jobs/${j.id}`,
      }));
    },
  },
  lever_board: {
    type: "lever_board",
    async list(board, { fetch }) {
      const data = (await getJson(fetch, `https://api.lever.co/v0/postings/${board}?mode=json`, "Lever")) as Record<
        string,
        unknown
      >[];
      return data.map((j) => ({
        ...leverDetails(j, board),
        externalId: String(j.id),
        canonicalUrl: `https://jobs.lever.co/${board}/${j.id}`,
      }));
    },
  },
  ashby_board: {
    type: "ashby_board",
    async list(board, { fetch }) {
      const data = (await getJson(fetch, `https://api.ashbyhq.com/posting-api/job-board/${board}`, "Ashby")) as {
        jobs?: Record<string, unknown>[];
      };
      return (data.jobs ?? [])
        .filter((j) => j.isListed !== false)
        .map((j) => ({
          ...ashbyDetails(j, board),
          externalId: String(j.id),
          canonicalUrl: `https://jobs.ashbyhq.com/${board}/${j.id}`,
        }));
    },
  },
  linkedin_search: linkedinSearch,
};
