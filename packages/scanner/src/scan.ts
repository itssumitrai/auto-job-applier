import type { Core, ScanResult, ScanSource, ScanSourceType } from "@aja/core";
import { connectors, type ScanDeps } from "./connectors.ts";
import { linkedinSearchUrl, RetryLaterError } from "./linkedin.ts";
import { hasPreferences, scoreJob } from "./score.ts";
import { normalizeUrl } from "./urls.ts";

/** Below this a posting isn't worth showing; at or above `QUEUE_SCORE` it's queued automatically. */
export const KEEP_SCORE = 40;
export const QUEUE_SCORE = 70;

const SYSTEM = { source: "system" } as const;

const JOB_SOURCE = {
  greenhouse_board: "greenhouse",
  lever_board: "lever",
  ashby_board: "ashby",
  linkedin_search: "linkedin",
} as const satisfies Record<ScanSourceType, string>;

const LINKEDIN_OFF = "LinkedIn scanning is turned off in Settings";

/**
 * Scans one board: lists its postings, skips known ones, scores the rest against the user's preferences (read fresh),
 * saves relevant ones, and queues strong matches while the queue is under the daily cap. Without preferences every
 * posting is saved for review and nothing is queued automatically.
 */
export async function runScan(core: Core, source: ScanSource, deps: ScanDeps, now = new Date()): Promise<ScanResult> {
  const result: ScanResult = { found: 0, added: 0, queued: 0, filtered: 0, error: null };
  let countsAsRun = true;
  try {
    const app = core.settings.get("app");
    if (source.type === "linkedin_search" && !app.linkedinScanning) throw new RetryLaterError(LINKEDIN_OFF);
    const postings = await connectors[source.type].list(source.board, { maxPages: app.linkedinMaxPages, ...deps });
    result.found = postings.length;
    const prefs = core.settings.get("preferences");
    const scoring = hasPreferences(prefs);
    let queueRoom = Math.max(0, prefs.dailyApplicationCap - (core.jobs.counts().queued ?? 0));

    for (const posting of postings) {
      if (core.jobs.findByUrl(posting.canonicalUrl)) continue;
      const { score, reasons, excluded } = scoreJob(posting, prefs);
      if (excluded || (scoring && score < KEEP_SCORE)) {
        result.filtered++;
        continue;
      }
      const queue = scoring && score >= QUEUE_SCORE && queueRoom > 0;
      const { job, created } = core.jobs.add(
        {
          source: JOB_SOURCE[source.type],
          externalId: posting.externalId,
          listingUrl: posting.canonicalUrl,
          canonicalUrl: posting.canonicalUrl,
          applyUrl: posting.applyUrl,
          ats: posting.ats === undefined ? JOB_SOURCE[source.type] : posting.ats,
          title: posting.title,
          company: posting.company,
          location: posting.location,
          remote: posting.remote,
          salaryText: posting.salaryText,
          description: posting.description,
          status: queue ? "queued" : "discovered",
        },
        SYSTEM,
      );
      if (!created) continue;
      if (scoring) core.jobs.update(job.id, { score, scoreReasons: reasons }, SYSTEM);
      result.added++;
      if (queue && job.status === "queued") {
        result.queued++;
        queueRoom--;
      }
    }
  } catch (error) {
    result.error = (error as Error).message;
    countsAsRun = !(error instanceof RetryLaterError);
  }
  core.scanSources.recordRun(source.id, result, countsAsRun ? now : null);
  return result;
}

/** Runs due scans every `intervalMs`, one at a time. The Hub starts it; tests call `runDue` directly. */
export function createScanScheduler(
  core: Core,
  { intervalMs = 15 * 60 * 1000, onError, ...deps }: ScanDeps & { intervalMs?: number; onError?: (e: unknown) => void },
) {
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<ScanResult[]> | null = null;

  async function runDue(): Promise<ScanResult[]> {
    if (running) return running;
    running = (async () => {
      const results: ScanResult[] = [];
      const linkedin = core.settings.get("app").linkedinScanning;
      for (const source of core.scanSources.due()) {
        // LinkedIn needs the opt-in and an open browser; without them it waits rather than recording failures.
        if (source.type === "linkedin_search" && (!linkedin || !deps.browser)) continue;
        results.push(await runScan(core, source, deps));
      }
      return results;
    })().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    runDue,
    start() {
      if (timer) return;
      const tick = () => void runDue().catch((e: unknown) => onError?.(e));
      timer = setInterval(tick, intervalMs);
      timer.unref();
      tick();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

/** The scan source a pasted link stands for: https://jobs.lever.co/acme → lever_board "acme", or a LinkedIn search. */
export function boardFromUrl(raw: string): { type: ScanSourceType; board: string } | null {
  const search = linkedinSearchUrl(raw);
  if (search) return { type: "linkedin_search", board: search };
  try {
    const { kind } = normalizeUrl(raw.trim());
    if (kind.kind !== "board" && kind.kind !== "job") return null;
    return { type: `${kind.ats}_board`, board: kind.board };
  } catch {
    return null;
  }
}
