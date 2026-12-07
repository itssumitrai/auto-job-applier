import { and, asc, count, desc, eq, inArray, like, ne, or, sql } from "drizzle-orm";
import { applications, importBatches, jobs } from "../db/schema.ts";
import {
  type ApplicationFinish,
  applicationFinishSchema,
  type ImportItem,
  type JobInput,
  type JobPatch,
  type JobStatus,
  jobInputSchema,
  jobPatchSchema,
} from "../schemas/jobs.ts";
import { jobDedupeHash } from "../text.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";
import { NotFoundError } from "./items.ts";

export type Job = typeof jobs.$inferSelect;
export type Application = typeof applications.$inferSelect;
export type ImportBatch = typeof importBatches.$inferSelect;

export interface JobListQuery {
  status?: JobStatus[];
  batchId?: string;
  /** Matches title or company. */
  search?: string;
  limit?: number;
  offset?: number;
}

export type JobAddResult =
  | { job: Job; created: true; duplicateOf: Job | null }
  | { job: Job; created: false; duplicateOf: null };

/** Fields recorded in the change log when they change. */
const LOGGED = ["status", "title", "company", "priority", "applyUrl"] as const;

/** Jobs to apply to, import batches, and the application attempts made for them. */
export function createJobsService({ db, bus }: ServiceDeps, changeLog: ChangeLogService) {
  function getById(id: string): Job {
    const row = db.select().from(jobs).where(eq(jobs.id, id)).get();
    if (!row) throw new NotFoundError("job", id);
    return row;
  }

  function emit(
    entity: "job" | "application",
    entityId: string,
    action: "create" | "update" | "delete",
    source: WriteContext["source"],
  ) {
    bus.emit("change", { entity, entityId, action, source });
  }

  return {
    get: getById,

    findByUrl(canonicalUrl: string): Job | undefined {
      return db.select().from(jobs).where(eq(jobs.canonicalUrl, canonicalUrl)).get();
    },

    /**
     * Adds a job unless its canonical URL is already known (then returns the existing one). A different URL for the
     * same company/title/location is kept but marked `duplicate`, so the user sees it rather than losing it silently.
     */
    add(input: JobInput, { source }: WriteContext): JobAddResult {
      const data = jobInputSchema.parse(input);
      return db.transaction((tx) => {
        const existing = tx.select().from(jobs).where(eq(jobs.canonicalUrl, data.canonicalUrl)).get();
        if (existing) return { job: existing, created: false, duplicateOf: null };

        const dedupeHash = jobDedupeHash(data.company, data.title, data.location);
        const original = dedupeHash
          ? tx
              .select()
              .from(jobs)
              .where(and(eq(jobs.dedupeHash, dedupeHash), ne(jobs.status, "duplicate")))
              .get()
          : undefined;
        const job = tx
          .insert(jobs)
          .values({
            ...data,
            dedupeHash,
            duplicateOf: original?.id ?? null,
            status: original ? "duplicate" : data.status,
          })
          .returning()
          .get();
        changeLog.record(tx, [
          {
            entity: "job",
            entityId: job.id,
            action: "create",
            newValue: { url: job.listingUrl, status: job.status },
            source,
          },
        ]);
        emit("job", job.id, "create", source);
        return { job, created: true, duplicateOf: original ?? null };
      });
    },

    list({ status, batchId, search, limit = 100, offset = 0 }: JobListQuery = {}): Job[] {
      const pattern = search ? `%${search.replace(/[%_]/g, "")}%` : undefined;
      return db
        .select()
        .from(jobs)
        .where(
          and(
            status?.length ? inArray(jobs.status, status) : undefined,
            batchId ? eq(jobs.importBatchId, batchId) : undefined,
            pattern ? or(like(jobs.title, pattern), like(jobs.company, pattern)) : undefined,
          ),
        )
        .orderBy(desc(jobs.createdAt), desc(jobs.id))
        .limit(limit)
        .offset(offset)
        .all();
    },

    /** Number of jobs per status, for the queue overview. */
    counts(batchId?: string): Partial<Record<JobStatus, number>> {
      const rows = db
        .select({ status: jobs.status, n: count() })
        .from(jobs)
        .where(batchId ? eq(jobs.importBatchId, batchId) : undefined)
        .groupBy(jobs.status)
        .all();
      return Object.fromEntries(rows.map((r) => [r.status, r.n]));
    },

    update(id: string, patch: JobPatch, { source }: WriteContext): Job {
      const changes = jobPatchSchema.parse(patch);
      return db.transaction((tx) => {
        const before = tx.select().from(jobs).where(eq(jobs.id, id)).get();
        if (!before) throw new NotFoundError("job", id);
        const merged = { ...before, ...changes };
        const job = tx
          .update(jobs)
          .set({
            ...changes,
            dedupeHash: jobDedupeHash(merged.company, merged.title, merged.location),
            updatedAt: new Date(),
          })
          .where(eq(jobs.id, id))
          .returning()
          .get();
        changeLog.record(
          tx,
          LOGGED.filter((f) => f in changes && before[f] !== job[f]).map((field) => ({
            entity: "job",
            entityId: id,
            action: "update" as const,
            field,
            oldValue: before[field],
            newValue: job[field],
            source,
          })),
        );
        emit("job", id, "update", source);
        return job;
      });
    },

    remove(id: string, { source }: WriteContext): void {
      db.transaction((tx) => {
        const before = tx.select().from(jobs).where(eq(jobs.id, id)).get();
        if (!before) throw new NotFoundError("job", id);
        tx.delete(jobs).where(eq(jobs.id, id)).run();
        changeLog.record(tx, [
          {
            entity: "job",
            entityId: id,
            action: "delete",
            oldValue: { url: before.listingUrl, title: before.title },
            source,
          },
        ]);
      });
      emit("job", id, "delete", source);
    },

    /** A batch of links, each `pending` until the import pipeline records its outcome. */
    createBatch(label: string | null, inputs: string[] = []): ImportBatch {
      const items: ImportItem[] = inputs.map((input) => ({
        input,
        canonicalUrl: null,
        outcome: "pending",
        reason: null,
        jobId: null,
        ats: null,
      }));
      const batch = db
        .insert(importBatches)
        .values({ label, items, status: inputs.length ? "processing" : "done" })
        .returning()
        .get();
      bus.emit("change", { entity: "import_batch", entityId: batch.id, action: "create", source: "system" });
      return batch;
    },

    updateBatchItem(batchId: string, index: number, item: Partial<ImportItem>): ImportBatch {
      const batch = db.transaction((tx) => {
        const row = tx.select().from(importBatches).where(eq(importBatches.id, batchId)).get();
        if (!row) throw new NotFoundError("import_batch", batchId);
        const items = row.items.map((it, i) => (i === index ? { ...it, ...item } : it));
        const done = items.every((it) => it.outcome !== "pending");
        return tx
          .update(importBatches)
          .set({ items, status: done ? "done" : "processing" })
          .where(eq(importBatches.id, batchId))
          .returning()
          .get();
      });
      bus.emit("change", { entity: "import_batch", entityId: batchId, action: "update", source: "system" });
      return batch;
    },

    listBatches(limit = 20): ImportBatch[] {
      return db.select().from(importBatches).orderBy(desc(importBatches.createdAt)).limit(limit).all();
    },

    getBatch(id: string): ImportBatch {
      const row = db.select().from(importBatches).where(eq(importBatches.id, id)).get();
      if (!row) throw new NotFoundError("import_batch", id);
      return row;
    },

    /**
     * Atomically takes the next queued job (highest priority, then score, then oldest), marks it `in_progress`, and
     * opens an application for it. Two clients calling at once never get the same job.
     */
    claimNext({ source }: WriteContext): { job: Job; application: Application } | null {
      const result = db.transaction((tx) => {
        const next = tx
          .select()
          .from(jobs)
          .where(eq(jobs.status, "queued"))
          .orderBy(desc(jobs.priority), sql`${jobs.score} is null`, desc(jobs.score), asc(jobs.createdAt))
          .limit(1)
          .get();
        if (!next) return null;
        const job = tx
          .update(jobs)
          .set({ status: "in_progress", updatedAt: new Date() })
          .where(eq(jobs.id, next.id))
          .returning()
          .get();
        const application = tx.insert(applications).values({ jobId: job.id, status: "in_progress" }).returning().get();
        changeLog.record(tx, [
          {
            entity: "job",
            entityId: job.id,
            action: "update",
            field: "status",
            oldValue: "queued",
            newValue: "in_progress",
            source,
          },
        ]);
        return { job, application };
      });
      if (result) emit("job", result.job.id, "update", source);
      return result;
    },

    /** Opens an application for a job the user picked directly (not from the queue). */
    startApplication(jobId: string, { source }: WriteContext): Application {
      const application = db.transaction((tx) => {
        const job = tx.select().from(jobs).where(eq(jobs.id, jobId)).get();
        if (!job) throw new NotFoundError("job", jobId);
        const open = tx
          .select()
          .from(applications)
          .where(and(eq(applications.jobId, jobId), eq(applications.status, "in_progress")))
          .get();
        if (open) return open;
        tx.update(jobs).set({ status: "in_progress", updatedAt: new Date() }).where(eq(jobs.id, jobId)).run();
        return tx.insert(applications).values({ jobId, status: "in_progress" }).returning().get();
      });
      emit("job", jobId, "update", source);
      return application;
    },

    /** Records how an application ended; the job's status follows it. */
    finishApplication(applicationId: string, input: ApplicationFinish, { source }: WriteContext): Application {
      const data = applicationFinishSchema.parse(input);
      const application = db.transaction((tx) => {
        const before = tx.select().from(applications).where(eq(applications.id, applicationId)).get();
        if (!before) throw new NotFoundError("application", applicationId);
        const row = tx
          .update(applications)
          .set({ ...data, finishedAt: new Date() })
          .where(eq(applications.id, applicationId))
          .returning()
          .get();
        const job = tx.select().from(jobs).where(eq(jobs.id, before.jobId)).get();
        tx.update(jobs).set({ status: data.status, updatedAt: new Date() }).where(eq(jobs.id, before.jobId)).run();
        changeLog.record(tx, [
          {
            entity: "job",
            entityId: before.jobId,
            action: "update",
            field: "status",
            oldValue: job?.status ?? null,
            newValue: data.status,
            source,
          },
        ]);
        return row;
      });
      emit("application", applicationId, "update", source);
      emit("job", application.jobId, "update", source);
      return application;
    },

    applications(jobId: string): Application[] {
      return db
        .select()
        .from(applications)
        .where(eq(applications.jobId, jobId))
        .orderBy(desc(applications.startedAt))
        .all();
    },
  };
}

export type JobsService = ReturnType<typeof createJobsService>;
