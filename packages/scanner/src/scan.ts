import type { Core, ScanResult, ScanSource, ScanSourceType } from "@aja/core";
import { connectors } from "./connectors.ts";
import type { Fetch } from "./enrich.ts";
import { hasPreferences, scoreJob } from "./score.ts";
import { normalizeUrl } from "./urls.ts";

/** Below this a posting isn't worth showing; at or above `QUEUE_SCORE` it's queued automatically. */
export const KEEP_SCORE = 40;
export const QUEUE_SCORE = 70;

const SYSTEM = { source: "system" } as const;

/**
 * Scans one board: lists its postings, skips known ones, scores the rest against the user's preferences (read fresh),
 * saves relevant ones, and queues strong matches while the queue is under the daily cap. Without preferences every
 * posting is saved for review and nothing is queued automatically.
 */
export async function runScan(core: Core, source: ScanSource, fetch: Fetch, now = new Date()): Promise<ScanResult> {
  const result: ScanResult = { found: 0, added: 0, queued: 0, filtered: 0, error: null };
  try {
    const postings = await connectors[source.type].list(source.board, fetch);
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
          source: source.type.replace("_board", "") as "greenhouse" | "lever" | "ashby",
          externalId: posting.externalId,
          listingUrl: posting.canonicalUrl,
          canonicalUrl: posting.canonicalUrl,
          applyUrl: posting.applyUrl,
          ats: source.type.replace("_board", ""),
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
  }
  core.scanSources.recordRun(source.id, result, now);
  return result;
}

/** Runs due scans every `intervalMs`, one at a time. The Hub starts it; tests call `runDue` directly. */
export function createScanScheduler(
  core: Core,
  {
    fetch,
    intervalMs = 15 * 60 * 1000,
    onError,
  }: { fetch: Fetch; intervalMs?: number; onError?: (e: unknown) => void },
) {
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<ScanResult[]> | null = null;

  async function runDue(): Promise<ScanResult[]> {
    if (running) return running;
    running = (async () => {
      const results: ScanResult[] = [];
      for (const source of core.scanSources.due()) results.push(await runScan(core, source, fetch));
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

/** The scan source a pasted board link stands for, e.g. https://jobs.lever.co/acme → lever_board "acme". */
export function boardFromUrl(raw: string): { type: ScanSourceType; board: string } | null {
  try {
    const { kind } = normalizeUrl(raw.trim());
    if (kind.kind !== "board" && kind.kind !== "job") return null;
    return { type: `${kind.ats}_board`, board: kind.board };
  } catch {
    return null;
  }
}
