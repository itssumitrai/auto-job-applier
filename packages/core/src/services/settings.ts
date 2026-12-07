import { eq } from "drizzle-orm";
import type { z } from "zod";
import { settings } from "../db/schema.ts";
import { appSettingsSchema, eeoSchema, preferencesSchema } from "../schemas/preferences.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";

/** Singleton documents stored in the `settings` key-value table, each with its own schema. */
const documentSchemas = {
  preferences: preferencesSchema,
  app: appSettingsSchema,
  eeo: eeoSchema,
} as const;

export type SettingsKey = keyof typeof documentSchemas;
export type SettingsValue<K extends SettingsKey> = z.infer<(typeof documentSchemas)[K]>;

export function createSettingsService({ db, bus }: ServiceDeps, changeLog: ChangeLogService) {
  function get<K extends SettingsKey>(key: K): SettingsValue<K> {
    const row = db.select().from(settings).where(eq(settings.key, key)).get();
    return documentSchemas[key].parse(row?.value ?? {}) as SettingsValue<K>;
  }

  return {
    get,

    /** Shallow-merges `patch` over the current value and validates the result. */
    update<K extends SettingsKey>(
      key: K,
      patch: Partial<SettingsValue<K>>,
      { source }: WriteContext,
    ): SettingsValue<K> {
      return db.transaction((tx) => {
        const before = get(key);
        const value = documentSchemas[key].parse({ ...before, ...patch }) as SettingsValue<K>;
        const now = new Date();
        tx.insert(settings)
          .values({ key, value, updatedAt: now })
          .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } })
          .run();
        changeLog.record(tx, [
          { entity: key, entityId: key, action: "update", oldValue: before, newValue: value, source },
        ]);
        bus.emit("change", { entity: key, entityId: key, action: "update", source });
        return value;
      });
    },
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;
