import { and, desc, eq } from "drizzle-orm";
import { scanSources } from "../db/schema.ts";
import {
  LINKEDIN_MIN_INTERVAL_HOURS,
  type ScanResult,
  type ScanSourceInput,
  type ScanSourcePatch,
  scanSourceInputSchema,
  scanSourcePatchSchema,
} from "../schemas/scan.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";
import { NotFoundError } from "./items.ts";

export type ScanSource = typeof scanSources.$inferSelect;

/** Job boards the user wants scanned, and when each last ran. */
export function createScanSourcesService({ db, bus }: ServiceDeps, changeLog: ChangeLogService) {
  function getById(id: string): ScanSource {
    const row = db.select().from(scanSources).where(eq(scanSources.id, id)).get();
    if (!row) throw new NotFoundError("scan_source", id);
    return row;
  }
  const emit = (entityId: string, action: "create" | "update" | "delete", source: WriteContext["source"]) =>
    bus.emit("change", { entity: "scan_source", entityId, action, source });

  return {
    get: getById,

    list(): ScanSource[] {
      return db.select().from(scanSources).orderBy(desc(scanSources.createdAt)).all();
    },

    /** Sources that are enabled and haven't run within their interval. */
    due(now = new Date()): ScanSource[] {
      return db
        .select()
        .from(scanSources)
        .where(eq(scanSources.enabled, true))
        .all()
        .filter((s) => {
          const hours =
            s.type === "linkedin_search" ? Math.max(s.intervalHours, LINKEDIN_MIN_INTERVAL_HOURS) : s.intervalHours;
          return !s.lastRunAt || now.getTime() - s.lastRunAt.getTime() >= hours * 3_600_000;
        });
    },

    /** Adds a board; adding one that exists returns it (re-enabled). */
    add(input: ScanSourceInput, { source }: WriteContext): { scanSource: ScanSource; created: boolean } {
      const data = scanSourceInputSchema.parse(input);
      return db.transaction((tx) => {
        const existing = tx
          .select()
          .from(scanSources)
          .where(and(eq(scanSources.type, data.type), eq(scanSources.board, data.board)))
          .get();
        if (existing) {
          const row = tx
            .update(scanSources)
            .set({ enabled: true })
            .where(eq(scanSources.id, existing.id))
            .returning()
            .get();
          return { scanSource: row, created: false };
        }
        const row = tx.insert(scanSources).values(data).returning().get();
        changeLog.record(tx, [{ entity: "scan_source", entityId: row.id, action: "create", newValue: data, source }]);
        emit(row.id, "create", source);
        return { scanSource: row, created: true };
      });
    },

    update(id: string, patch: ScanSourcePatch, { source }: WriteContext): ScanSource {
      const data = scanSourcePatchSchema.parse(patch);
      return db.transaction((tx) => {
        const before = getById(id);
        const row = tx.update(scanSources).set(data).where(eq(scanSources.id, id)).returning().get();
        changeLog.record(tx, [
          { entity: "scan_source", entityId: id, action: "update", oldValue: before, newValue: row, source },
        ]);
        emit(id, "update", source);
        return row;
      });
    },

    remove(id: string, { source }: WriteContext): void {
      db.transaction((tx) => {
        const before = getById(id);
        tx.delete(scanSources).where(eq(scanSources.id, id)).run();
        changeLog.record(tx, [{ entity: "scan_source", entityId: id, action: "delete", oldValue: before, source }]);
      });
      emit(id, "delete", source);
    },

    /**
     * Not audited: run bookkeeping, not user data. `at: null` records the result without counting it as a run, so a
     * scan that couldn't start (e.g. the browser was closed) is retried on the next tick.
     */
    recordRun(id: string, result: ScanResult, at: Date | null = new Date()): ScanSource {
      const row = db
        .update(scanSources)
        .set(at ? { lastRunAt: at, lastResult: result } : { lastResult: result })
        .where(eq(scanSources.id, id))
        .returning()
        .get();
      if (!row) throw new NotFoundError("scan_source", id);
      emit(id, "update", "system");
      return row;
    },
  };
}

export type ScanSourcesService = ReturnType<typeof createScanSourcesService>;
