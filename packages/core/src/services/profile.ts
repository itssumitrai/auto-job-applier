import { eq } from "drizzle-orm";
import { profile } from "../db/schema.ts";
import {
  emptyProfile,
  type Profile,
  type ProfileField,
  type ProfilePatch,
  profilePatchSchema,
  profileSchema,
} from "../schemas/profile.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";

const PROFILE_ID = 1;

export interface ProfileUpdateOptions extends WriteContext {
  /** Allow a resume import to overwrite fields the user edited by hand (only after explicit review). */
  overrideLocked?: boolean;
}

export interface ProfileUpdateResult {
  profile: Profile;
  changed: ProfileField[];
  /** Fields left untouched because the user locked them by editing manually. */
  skipped: ProfileField[];
}

export interface ProfileState {
  profile: Profile;
  lockedFields: ProfileField[];
  updatedAt: Date | null;
}

export function createProfileService({ db, bus }: ServiceDeps, changeLog: ChangeLogService) {
  function read(): ProfileState {
    const row = db.select().from(profile).where(eq(profile.id, PROFILE_ID)).get();
    if (!row) return { profile: emptyProfile(), lockedFields: [], updatedAt: null };
    return {
      profile: profileSchema.parse(row.data),
      lockedFields: row.lockedFields as ProfileField[],
      updatedAt: row.updatedAt,
    };
  }

  return {
    get: (): Profile => read().profile,
    getState: read,

    update(patch: ProfilePatch, { source, overrideLocked = false }: ProfileUpdateOptions): ProfileUpdateResult {
      const parsed = profilePatchSchema.parse(patch);

      return db.transaction((tx) => {
        const current = read();
        const locked = new Set(current.lockedFields);
        const next: Profile = { ...current.profile };
        const changed: ProfileField[] = [];
        const skipped: ProfileField[] = [];

        for (const [key, value] of Object.entries(parsed) as [ProfileField, unknown][]) {
          if (value === undefined) continue;
          if (source === "resume_import" && locked.has(key) && !overrideLocked) {
            skipped.push(key);
            continue;
          }
          if (JSON.stringify(current.profile[key]) === JSON.stringify(value)) continue;
          (next as Record<ProfileField, unknown>)[key] = value;
          changed.push(key);
          if (source === "web") locked.add(key);
        }

        if (changed.length === 0) return { profile: current.profile, changed, skipped };

        const validated = profileSchema.parse(next);
        const values = { data: validated, lockedFields: [...locked], updatedAt: new Date() };
        tx.insert(profile)
          .values({ id: PROFILE_ID, ...values })
          .onConflictDoUpdate({ target: profile.id, set: values })
          .run();
        changeLog.record(
          tx,
          changed.map((field) => ({
            entity: "profile",
            entityId: String(PROFILE_ID),
            action: "update" as const,
            field,
            oldValue: current.profile[field],
            newValue: validated[field],
            source,
          })),
        );
        bus.emit("change", { entity: "profile", entityId: String(PROFILE_ID), action: "update", source });
        return { profile: validated, changed, skipped };
      });
    },

    /** Removes the manual-edit lock so future resume imports may update these fields again. */
    unlock(fields: ProfileField[]): void {
      const current = read();
      if (!current.updatedAt) return;
      const remaining = current.lockedFields.filter((f) => !fields.includes(f));
      db.update(profile).set({ lockedFields: remaining }).where(eq(profile.id, PROFILE_ID)).run();
    },
  };
}

export type ProfileService = ReturnType<typeof createProfileService>;
