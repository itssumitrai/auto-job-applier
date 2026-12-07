import { and, asc, eq, sql } from "drizzle-orm";
import { profileItems } from "../db/schema.ts";
import { type ItemData, type ItemKind, itemSchemas } from "../schemas/items.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";

export interface Item<K extends ItemKind> {
  id: string;
  kind: K;
  data: ItemData<K>;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export class NotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} ${id} not found`);
    this.name = "NotFoundError";
  }
}

/** CRUD for list-shaped profile sections (experience, education, skills, …). */
export function createItemsService({ db, bus }: ServiceDeps, changeLog: ChangeLogService) {
  function toItem<K extends ItemKind>(kind: K, row: typeof profileItems.$inferSelect): Item<K> {
    return { ...row, kind, data: itemSchemas[kind].parse(row.data) as ItemData<K> };
  }

  function getRow(kind: ItemKind, id: string) {
    return db
      .select()
      .from(profileItems)
      .where(and(eq(profileItems.kind, kind), eq(profileItems.id, id)))
      .get();
  }

  return {
    list<K extends ItemKind>(kind: K): Item<K>[] {
      return db
        .select()
        .from(profileItems)
        .where(eq(profileItems.kind, kind))
        .orderBy(asc(profileItems.sortOrder), asc(profileItems.createdAt))
        .all()
        .map((row) => toItem(kind, row));
    },

    get<K extends ItemKind>(kind: K, id: string): Item<K> {
      const row = getRow(kind, id);
      if (!row) throw new NotFoundError(kind, id);
      return toItem(kind, row);
    },

    create<K extends ItemKind>(kind: K, input: unknown, { source }: WriteContext): Item<K> {
      const data = itemSchemas[kind].parse(input);
      return db.transaction((tx) => {
        const { max } = tx
          .select({ max: sql<number>`coalesce(max(${profileItems.sortOrder}), -1)` })
          .from(profileItems)
          .where(eq(profileItems.kind, kind))
          .get() ?? { max: -1 };
        const row = tx
          .insert(profileItems)
          .values({ kind, data, sortOrder: max + 1 })
          .returning()
          .get();
        changeLog.record(tx, [{ entity: kind, entityId: row.id, action: "create", newValue: data, source }]);
        bus.emit("change", { entity: kind, entityId: row.id, action: "create", source });
        return toItem(kind, row);
      });
    },

    /** Shallow-merges `patch` into the item and re-validates the result. */
    update<K extends ItemKind>(kind: K, id: string, patch: Record<string, unknown>, { source }: WriteContext): Item<K> {
      return db.transaction((tx) => {
        const existing = getRow(kind, id);
        if (!existing) throw new NotFoundError(kind, id);
        const before = itemSchemas[kind].parse(existing.data);
        const data = itemSchemas[kind].parse({ ...before, ...patch });
        const row = tx
          .update(profileItems)
          .set({ data, updatedAt: new Date() })
          .where(eq(profileItems.id, id))
          .returning()
          .get();
        changeLog.record(tx, [
          { entity: kind, entityId: id, action: "update", oldValue: before, newValue: data, source },
        ]);
        bus.emit("change", { entity: kind, entityId: id, action: "update", source });
        return toItem(kind, row);
      });
    },

    remove(kind: ItemKind, id: string, { source }: WriteContext): void {
      db.transaction((tx) => {
        const existing = getRow(kind, id);
        if (!existing) throw new NotFoundError(kind, id);
        tx.delete(profileItems).where(eq(profileItems.id, id)).run();
        changeLog.record(tx, [{ entity: kind, entityId: id, action: "delete", oldValue: existing.data, source }]);
        bus.emit("change", { entity: kind, entityId: id, action: "delete", source });
      });
    },

    /** Sets the display order to match `ids` (pass every id of the kind). */
    reorder(kind: ItemKind, ids: string[], { source }: WriteContext): void {
      db.transaction((tx) => {
        ids.forEach((id, index) => {
          tx.update(profileItems)
            .set({ sortOrder: index })
            .where(and(eq(profileItems.kind, kind), eq(profileItems.id, id)))
            .run();
        });
      });
      bus.emit("change", { entity: kind, entityId: "*", action: "update", source });
    },
  };
}

export type ItemsService = ReturnType<typeof createItemsService>;
