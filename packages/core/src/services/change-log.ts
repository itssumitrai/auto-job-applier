import { and, desc, eq } from "drizzle-orm";
import { changeLog } from "../db/schema.ts";
import type { ServiceDeps, Tx } from "./context.ts";

export type ChangeLogEntry = typeof changeLog.$inferSelect;
export type NewChangeLogEntry = Omit<typeof changeLog.$inferInsert, "id" | "createdAt">;

export interface ChangeLogQuery {
  entity?: string;
  entityId?: string;
  limit?: number;
}

export function createChangeLogService({ db }: ServiceDeps) {
  return {
    /** Records entries inside the caller's transaction so the log never diverges from the data. */
    record(tx: Tx, entries: NewChangeLogEntry[]): void {
      if (entries.length > 0) tx.insert(changeLog).values(entries).run();
    },

    list({ entity, entityId, limit = 100 }: ChangeLogQuery = {}): ChangeLogEntry[] {
      const filters = [
        entity ? eq(changeLog.entity, entity) : undefined,
        entityId ? eq(changeLog.entityId, entityId) : undefined,
      ];
      return db
        .select()
        .from(changeLog)
        .where(and(...filters))
        .orderBy(desc(changeLog.id))
        .limit(limit)
        .all();
    },
  };
}

export type ChangeLogService = ReturnType<typeof createChangeLogService>;
