import type { Core, ImportBatch, ImportItem, WriteContext } from "@aja/core";
import { enrich, type Fetch } from "./enrich.ts";
import { extractUrls, type NormalizedUrl, normalizeUrl } from "./urls.ts";

export interface ImportInput {
  /** Free text containing links (pasted list, CSV, bookmarks export), and/or explicit URLs. */
  text?: string;
  urls?: string[];
  label?: string | null;
  priority?: number;
  /** Put ready jobs straight into the queue instead of leaving them for review. */
  queue?: boolean;
}

export interface ImportDeps {
  fetch: Fetch;
  /** Parallel lookups; kept low to be polite to job boards. */
  concurrency?: number;
}

/** Links from the input, deduplicated as given. Throws when there are none. */
export function collectLinks({ text = "", urls = [] }: ImportInput): string[] {
  const links = [...new Set([...urls.map((u) => u.trim()).filter(Boolean), ...extractUrls(text)])];
  if (links.length === 0) throw new Error("No links found. Paste URLs starting with http:// or https://");
  if (links.length > 500) throw new Error("Up to 500 links per import");
  return links;
}

function atsOf(link: NormalizedUrl): string | null {
  const { kind } = link;
  if (kind.kind === "job" || kind.kind === "board") return kind.ats;
  if (kind.kind === "linkedin_job") return "linkedin";
  return kind.ats;
}

/**
 * Imports links as jobs: normalize → dedupe (within the batch and against saved jobs) → classify → enrich → save.
 * Returns the batch at once; `done` resolves when every link has an outcome. Progress is visible through the batch
 * (and the change events it emits) while it runs. Manual links are never skipped for a low score.
 */
export function startImport(core: Core, input: ImportInput, deps: ImportDeps, ctx: WriteContext) {
  const links = collectLinks(input);
  const batch = core.jobs.createBatch(input.label ?? null, links);
  const update = (i: number, item: Partial<ImportItem>) => core.jobs.updateBatchItem(batch.id, i, item);

  const work: { index: number; link: NormalizedUrl }[] = [];
  const seen = new Map<string, number>();
  links.forEach((raw, i) => {
    let link: NormalizedUrl;
    try {
      link = normalizeUrl(raw);
    } catch {
      update(i, { outcome: "invalid", reason: "Not a valid web link" });
      return;
    }
    const ats = atsOf(link);
    if (link.kind.kind === "board") {
      update(i, {
        canonicalUrl: link.url,
        ats,
        outcome: "job_board",
        reason: `The whole ${link.kind.ats} board for "${link.kind.board}"; add it as a scan source on the Sources page instead`,
      });
      return;
    }
    const earlier = seen.get(link.url);
    if (earlier !== undefined) {
      update(i, { canonicalUrl: link.url, ats, outcome: "duplicate", reason: `Same job as link ${earlier + 1}` });
      return;
    }
    seen.set(link.url, i);
    const existing = core.jobs.findByUrl(link.url);
    if (existing) {
      update(i, {
        canonicalUrl: link.url,
        ats,
        outcome: "duplicate",
        jobId: existing.id,
        reason: `Already in your jobs (${existing.status.replace("_", " ")})`,
      });
      return;
    }
    work.push({ index: i, link });
  });

  const process = async ({ index, link }: { index: number; link: NormalizedUrl }) => {
    const ats = atsOf(link);
    const result = await enrich(link, deps.fetch);
    if (result.status === "closed" || result.status === "invalid") {
      update(index, { canonicalUrl: link.url, ats, outcome: result.status, reason: result.reason });
      return;
    }
    const details = result.status === "ok" ? result.details : null;
    const { job, duplicateOf } = core.jobs.add(
      {
        source: "manual",
        externalId: link.kind.kind === "job" || link.kind.kind === "linkedin_job" ? link.kind.jobId : null,
        listingUrl: links[index] ?? link.url,
        canonicalUrl: link.url,
        applyUrl: details?.applyUrl ?? null,
        ats,
        title: details?.title ?? null,
        company: details?.company ?? null,
        location: details?.location ?? null,
        remote: details?.remote ?? null,
        salaryText: details?.salaryText ?? null,
        description: details?.description ?? null,
        status: input.queue && details ? "queued" : "discovered",
        priority: input.priority ?? 0,
        importBatchId: batch.id,
      },
      ctx,
    );
    update(index, {
      canonicalUrl: link.url,
      ats,
      jobId: job.id,
      ...(duplicateOf
        ? { outcome: "duplicate", reason: `Same job as "${duplicateOf.title ?? duplicateOf.canonicalUrl}"` }
        : result.status === "needs_browser"
          ? { outcome: "needs_browser", reason: result.reason }
          : { outcome: "ready", reason: null }),
    });
  };

  const done = (async (): Promise<ImportBatch> => {
    const queue = [...work];
    const workers = Array.from({ length: Math.min(deps.concurrency ?? 4, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          await process(next);
        } catch (error) {
          update(next.index, { canonicalUrl: next.link.url, outcome: "invalid", reason: (error as Error).message });
        }
      }
    });
    await Promise.all(workers);
    return core.jobs.getBatch(batch.id);
  })();

  return { batch, done };
}
