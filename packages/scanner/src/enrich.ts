import { decodeEntities, htmlToText } from "./html.ts";
import type { NormalizedUrl } from "./urls.ts";

export interface JobDetails {
  title: string | null;
  company: string | null;
  location: string | null;
  remote: boolean | null;
  salaryText: string | null;
  description: string | null;
  applyUrl: string | null;
}

export type Enrichment =
  | { status: "ok"; details: JobDetails }
  | { status: "closed"; reason: string }
  | { status: "needs_browser"; reason: string }
  | { status: "invalid"; reason: string };

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 15_000;
const MAX_DESCRIPTION = 20_000;

const empty: JobDetails = {
  title: null,
  company: null,
  location: null,
  remote: null,
  salaryText: null,
  description: null,
  applyUrl: null,
};

export async function get(fetch: Fetch, url: string, accept: string): Promise<Response> {
  return fetch(url, {
    headers: { accept, "user-agent": "auto-job-applier (personal job application assistant)" },
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

const clip = (text: string | null | undefined) => (text ? text.slice(0, MAX_DESCRIPTION) : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function salary(min: unknown, max: unknown, currency: unknown, interval: unknown): string | null {
  if (typeof min !== "number" && typeof max !== "number") return null;
  const range = [min, max].filter((n): n is number => typeof n === "number").join("–");
  return [range, str(currency), str(interval)?.replace(/-/g, " ")].filter(Boolean).join(" ");
}

/** Job objects from the public APIs (same shape in single-job and whole-board responses). */
export function greenhouseDetails(j: Record<string, unknown>, board: string): JobDetails {
  return {
    ...empty,
    title: str(j.title),
    company: str(j.company_name) ?? board,
    location: str((j.location as { name?: unknown } | undefined)?.name),
    description: clip(typeof j.content === "string" ? htmlToText(decodeEntities(j.content)) : null),
    applyUrl: str(j.absolute_url),
  };
}

export function leverDetails(j: Record<string, unknown>, board: string): JobDetails {
  const categories = (j.categories ?? {}) as Record<string, unknown>;
  const range = (j.salaryRange ?? {}) as Record<string, unknown>;
  return {
    title: str(j.text),
    company: board,
    location: str(categories.location),
    remote: j.workplaceType === "remote" ? true : j.workplaceType ? false : null,
    salaryText: salary(range.min, range.max, range.currency, range.interval),
    description: clip(str(j.descriptionPlain)),
    applyUrl: str(j.applyUrl) ?? str(j.hostedUrl),
  };
}

export function ashbyDetails(j: Record<string, unknown>, board: string): JobDetails {
  return {
    ...empty,
    title: str(j.title),
    company: board,
    location: str(j.location),
    remote: typeof j.isRemote === "boolean" ? j.isRemote : null,
    description: clip(str(j.descriptionPlain)),
    applyUrl: str(j.applyUrl),
  };
}

/** Public job-board APIs: sanctioned, fast and structured, so preferred over fetching pages. */
async function fromAts(
  fetch: Fetch,
  ats: "greenhouse" | "lever" | "ashby",
  board: string,
  jobId: string,
): Promise<Enrichment> {
  if (ats === "greenhouse") {
    const res = await get(
      fetch,
      `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${jobId}`,
      "application/json",
    );
    if (res.status === 404) return { status: "closed", reason: "The posting is no longer on the board" };
    if (!res.ok) return { status: "invalid", reason: `Greenhouse answered ${res.status}` };
    return { status: "ok", details: greenhouseDetails((await res.json()) as Record<string, unknown>, board) };
  }
  if (ats === "lever") {
    const res = await get(fetch, `https://api.lever.co/v0/postings/${board}/${jobId}`, "application/json");
    if (res.status === 404) return { status: "closed", reason: "The posting is no longer on the board" };
    if (!res.ok) return { status: "invalid", reason: `Lever answered ${res.status}` };
    return { status: "ok", details: leverDetails((await res.json()) as Record<string, unknown>, board) };
  }
  const res = await get(fetch, `https://api.ashbyhq.com/posting-api/job-board/${board}`, "application/json");
  if (res.status === 404) return { status: "invalid", reason: "Unknown Ashby job board" };
  if (!res.ok) return { status: "invalid", reason: `Ashby answered ${res.status}` };
  const { jobs = [] } = (await res.json()) as { jobs?: Record<string, unknown>[] };
  const j = jobs.find((x) => String(x.id).toLowerCase() === jobId.toLowerCase());
  if (!j) return { status: "closed", reason: "The posting is no longer on the board" };
  return { status: "ok", details: ashbyDetails(j, board) };
}

/** schema.org JobPosting objects in the page's JSON-LD (possibly nested in @graph or arrays). */
function jobPostings(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      const type = obj["@type"];
      if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) out.push(obj);
      if (obj["@graph"]) visit(obj["@graph"]);
    }
  };
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(decodeEntities(m[1] ?? "")));
    } catch {
      // Malformed JSON-LD is common; skip it.
    }
  }
  return out;
}

function postingLocation(loc: unknown): string | null {
  const first = Array.isArray(loc) ? loc[0] : loc;
  const address = (first as { address?: Record<string, unknown> } | undefined)?.address;
  if (!address) return null;
  return (
    [address.addressLocality, address.addressRegion, address.addressCountry]
      .map((p) => (typeof p === "string" ? p : str((p as { name?: unknown } | undefined)?.name)))
      .filter(Boolean)
      .join(", ") || null
  );
}

/** Any other site: read the JobPosting structured data most career sites publish for search engines. */
async function fromPage(fetch: Fetch, url: string, now: Date): Promise<Enrichment> {
  let res: Response;
  try {
    res = await get(fetch, url, "text/html");
  } catch (error) {
    return { status: "invalid", reason: `Unreachable: ${(error as Error).message}` };
  }
  if (res.status === 404 || res.status === 410) return { status: "closed", reason: `The page is gone (${res.status})` };
  if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 999) {
    return { status: "needs_browser", reason: "The site blocks automated requests; it will be read in your browser" };
  }
  if (!res.ok) return { status: "invalid", reason: `The site answered ${res.status}` };
  const html = await res.text();
  const posting = jobPostings(html)[0];
  if (!posting) {
    return { status: "needs_browser", reason: "No job details in the page source; it will be read in your browser" };
  }
  const validThrough = str(posting.validThrough);
  if (validThrough && new Date(validThrough) < now) return { status: "closed", reason: "The posting has expired" };
  const org = posting.hiringOrganization as { name?: unknown } | string | undefined;
  const base = (posting.baseSalary as { currency?: unknown; value?: Record<string, unknown> } | undefined) ?? undefined;
  return {
    status: "ok",
    details: {
      title: str(posting.title),
      company: typeof org === "string" ? str(org) : str(org?.name),
      location: postingLocation(posting.jobLocation),
      remote: posting.jobLocationType === "TELECOMMUTE" ? true : null,
      salaryText: base?.value
        ? salary(base.value.minValue ?? base.value.value, base.value.maxValue, base.currency, base.value.unitText)
        : null,
      description: clip(
        typeof posting.description === "string" ? htmlToText(decodeEntities(posting.description)) : null,
      ),
      applyUrl: str(posting.url) ?? null,
    },
  };
}

/** Looks up title, company and description for a normalized job link. */
export async function enrich(link: NormalizedUrl, fetch: Fetch, now = new Date()): Promise<Enrichment> {
  const { kind } = link;
  try {
    if (kind.kind === "job") return await fromAts(fetch, kind.ats, kind.board, kind.jobId);
    if (kind.kind === "linkedin_job") {
      return { status: "needs_browser", reason: "LinkedIn jobs are read in your browser, where you're signed in" };
    }
    if (kind.kind === "board") return { status: "invalid", reason: "This is a job board, not a single job" };
    return await fromPage(fetch, link.url, now);
  } catch (error) {
    return { status: "invalid", reason: `Lookup failed: ${(error as Error).message}` };
  }
}
