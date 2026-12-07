import { desc, eq, ne } from "drizzle-orm";
import { llmConnections } from "../db/schema.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";
import { NotFoundError } from "./items.ts";

export type LlmConnection = typeof llmConnections.$inferSelect;

export interface NewLlmConnection {
  name: string;
  provider: string;
  model: string;
  baseUrl: string | null;
  secretRef: string | null;
}

export interface LlmTestOutcome {
  ok: boolean;
  capabilities: Record<string, boolean>;
}

/**
 * Metadata for the LLMs the user connected. Provider-agnostic on purpose: provider validation and the API keys
 * themselves are handled by `@aja/llm` and the OS keychain.
 */
export function createLlmConnectionsService({ db, bus }: ServiceDeps, changeLog: ChangeLogService) {
  function getById(id: string): LlmConnection {
    const row = db.select().from(llmConnections).where(eq(llmConnections.id, id)).get();
    if (!row) throw new NotFoundError("llm_connection", id);
    return row;
  }

  function emit(entityId: string, action: "create" | "update" | "delete", source: WriteContext["source"]) {
    bus.emit("change", { entity: "llm_connection", entityId, action, source });
  }

  return {
    get: getById,

    list(): LlmConnection[] {
      return db.select().from(llmConnections).orderBy(desc(llmConnections.createdAt)).all();
    },

    /** Read on every use (no caching) so switching the default takes effect immediately. */
    getDefault(): LlmConnection | undefined {
      return db.select().from(llmConnections).where(eq(llmConnections.isDefault, true)).get();
    },

    /** The first connection becomes the default. */
    create(input: NewLlmConnection, { source }: WriteContext): LlmConnection {
      return db.transaction((tx) => {
        const hasDefault = tx.select().from(llmConnections).where(eq(llmConnections.isDefault, true)).get();
        const row = tx
          .insert(llmConnections)
          .values({ ...input, isDefault: !hasDefault })
          .returning()
          .get();
        const { secretRef: _secret, ...logged } = input;
        changeLog.record(tx, [
          { entity: "llm_connection", entityId: row.id, action: "create", newValue: logged, source },
        ]);
        emit(row.id, "create", source);
        return row;
      });
    },

    update(id: string, patch: Partial<NewLlmConnection>, { source }: WriteContext): LlmConnection {
      return db.transaction((tx) => {
        getById(id);
        const row = tx
          .update(llmConnections)
          .set({ ...patch, updatedAt: new Date() })
          .where(eq(llmConnections.id, id))
          .returning()
          .get();
        const { secretRef: _secret, ...logged } = patch;
        changeLog.record(tx, [{ entity: "llm_connection", entityId: id, action: "update", newValue: logged, source }]);
        emit(id, "update", source);
        return row;
      });
    },

    setDefault(id: string, { source }: WriteContext): LlmConnection {
      return db.transaction((tx) => {
        getById(id);
        tx.update(llmConnections).set({ isDefault: false }).where(ne(llmConnections.id, id)).run();
        const row = tx
          .update(llmConnections)
          .set({ isDefault: true, updatedAt: new Date() })
          .where(eq(llmConnections.id, id))
          .returning()
          .get();
        changeLog.record(tx, [
          { entity: "llm_connection", entityId: id, action: "update", field: "isDefault", newValue: true, source },
        ]);
        emit(id, "update", source);
        return row;
      });
    },

    recordTest(id: string, { ok, capabilities }: LlmTestOutcome): LlmConnection {
      return db
        .update(llmConnections)
        .set({ lastTestOk: ok, capabilities, lastTestedAt: new Date() })
        .where(eq(llmConnections.id, id))
        .returning()
        .get();
    },

    /** Removes the row; if it was the default, the most recent remaining connection becomes the default. */
    remove(id: string, { source }: WriteContext): LlmConnection {
      return db.transaction((tx) => {
        const existing = getById(id);
        tx.delete(llmConnections).where(eq(llmConnections.id, id)).run();
        if (existing.isDefault) {
          const next = tx.select().from(llmConnections).orderBy(desc(llmConnections.createdAt)).get();
          if (next) tx.update(llmConnections).set({ isDefault: true }).where(eq(llmConnections.id, next.id)).run();
        }
        changeLog.record(tx, [{ entity: "llm_connection", entityId: id, action: "delete", source }]);
        emit(id, "delete", source);
        return existing;
      });
    },
  };
}

export type LlmConnectionsService = ReturnType<typeof createLlmConnectionsService>;
