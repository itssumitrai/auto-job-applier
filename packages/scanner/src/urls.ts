/** Finds every http(s) URL in free text: one per line, CSV cells, an email, or a bookmarks HTML export. */
export function extractUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s"'<>()[\]{}|\\^`,]+/gi) ?? [];
  const urls = found.map((u) => u.replace(/[.,;:!?)\]}>'"]+$/, "").replace(/&amp;/g, "&"));
  return [...new Set(urls)];
}

/** Query parameters that only track where a click came from. Identifying ones (gh_jid, currentJobId) are kept. */
const TRACKING = [
  /^utm_/,
  /^gh_src$/,
  /^lever-(source|origin|via)/,
  /^source$/,
  /^ref$/,
  /^refid$/i,
  /^trk/i,
  /^trackingid$/i,
  /^src$/,
  /^fbclid$/,
  /^gclid$/,
  /^mc_[ce]id$/,
  /^ebp$/,
  /^ebc$/,
  /^ebv$/,
];

export type UrlKind =
  | { kind: "job"; ats: "greenhouse" | "lever" | "ashby"; board: string; jobId: string }
  | { kind: "board"; ats: "greenhouse" | "lever" | "ashby"; board: string }
  | { kind: "linkedin_job"; jobId: string }
  | { kind: "generic"; ats: string | null };

export interface NormalizedUrl {
  url: string;
  kind: UrlKind;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** ATS hosts we can't call an API for but still recognize, so the form engine knows what to expect. */
function genericAts(host: string): string | null {
  if (/myworkdayjobs\.com$|workday\.com$/.test(host)) return "workday";
  if (/smartrecruiters\.com$/.test(host)) return "smartrecruiters";
  if (/icims\.com$/.test(host)) return "icims";
  if (/workable\.com$/.test(host)) return "workable";
  return null;
}

/** URL shapes of the ATSs with public job APIs: a posting (board + id) and a whole board. */
const ATS_SHAPES: {
  ats: "greenhouse" | "lever" | "ashby";
  host: RegExp;
  job: RegExp;
  board: RegExp;
  jobUrl: (host: string, board: string, id: string) => string;
  boardUrl: (host: string, board: string) => string;
}[] = [
  {
    ats: "greenhouse",
    host: /^(boards|job-boards)(\.eu)?\.greenhouse\.io$/,
    job: /^\/([\w-]+)\/jobs\/(\d+)$/,
    board: /^\/([\w-]+)$/,
    jobUrl: (_, board, id) => `https://job-boards.greenhouse.io/${board}/jobs/${id}`,
    boardUrl: (_, board) => `https://job-boards.greenhouse.io/${board}`,
  },
  {
    ats: "lever",
    host: /^jobs(\.eu)?\.lever\.co$/,
    job: new RegExp(`^/([\\w.-]+)/(${UUID})(/apply)?$`, "i"),
    board: /^\/([\w.-]+)$/,
    jobUrl: (host, board, id) => `https://${host}/${board}/${id}`,
    boardUrl: (host, board) => `https://${host}/${board}`,
  },
  {
    ats: "ashby",
    host: /^jobs\.ashbyhq\.com$/,
    job: new RegExp(`^/([^/]+)/(${UUID})(/application)?$`, "i"),
    board: /^\/([^/]+)$/,
    jobUrl: (_, board, id) => `https://jobs.ashbyhq.com/${board}/${id}`,
    boardUrl: (_, board) => `https://jobs.ashbyhq.com/${board}`,
  },
];

/**
 * Canonical form of a job link: https, lowercase host, no tracking parameters or fragment, and known ATS URL shapes
 * collapsed to one (embed → hosted, /apply → posting). Throws on anything that isn't an http(s) URL.
 */
export function normalizeUrl(raw: string): NormalizedUrl {
  const url = new URL(raw.trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Not a web link");
  url.protocol = "https:";
  url.hostname = url.hostname.toLowerCase().replace(/^www\.(?=(boards|jobs)\.)/, "");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING.some((re) => re.test(key))) url.searchParams.delete(key);
  }
  const host = url.hostname;
  const path = url.pathname.replace(/\/+$/, "");

  if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(host) && path.startsWith("/embed/")) {
    const board = url.searchParams.get("for");
    const token = url.searchParams.get("token");
    if (board && token)
      return job("greenhouse", board, token, `https://job-boards.greenhouse.io/${board}/jobs/${token}`);
    if (board) return boardUrl("greenhouse", board, `https://job-boards.greenhouse.io/${board}`);
  }
  for (const shape of ATS_SHAPES) {
    if (!shape.host.test(host)) continue;
    const posting = path.match(shape.job);
    if (posting?.[1] && posting[2])
      return job(shape.ats, posting[1], posting[2], shape.jobUrl(host, posting[1], posting[2]));
    const board = path.match(shape.board);
    if (board?.[1]) return boardUrl(shape.ats, board[1], shape.boardUrl(host, board[1]));
  }

  if (/(^|\.)linkedin\.com$/.test(host)) {
    const id = path.match(/\/jobs\/view\/(?:[\w-]*?-)?(\d+)$/)?.[1] ?? url.searchParams.get("currentJobId");
    if (id && /^\d+$/.test(id)) {
      return { url: `https://www.linkedin.com/jobs/view/${id}`, kind: { kind: "linkedin_job", jobId: id } };
    }
  }

  url.pathname = path || "/";
  url.searchParams.sort();
  return { url: url.toString(), kind: { kind: "generic", ats: genericAts(host) } };
}

function job(ats: "greenhouse" | "lever" | "ashby", board: string, jobId: string, url: string): NormalizedUrl {
  return { url, kind: { kind: "job", ats, board, jobId } };
}

function boardUrl(ats: "greenhouse" | "lever" | "ashby", board: string, url: string): NormalizedUrl {
  return { url, kind: { kind: "board", ats, board } };
}
