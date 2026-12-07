import { type Db, openDb } from "./db/client.ts";
import { EventBus } from "./events.ts";
import { createAnswersService } from "./services/answers.ts";
import { createChangeLogService } from "./services/change-log.ts";
import { createItemsService } from "./services/items.ts";
import { createProfileService } from "./services/profile.ts";

/** All domain services wired to one database and event bus. Apps create exactly one per process. */
export function createCore(dbPath: string) {
  const { db, close } = openDb(dbPath);
  const bus = new EventBus();
  const deps = { db, bus };
  const changeLog = createChangeLogService(deps);

  return {
    db: db as Db,
    bus,
    close,
    changeLog,
    profile: createProfileService(deps, changeLog),
    items: createItemsService(deps, changeLog),
    answers: createAnswersService(deps, changeLog),
  };
}

export type Core = ReturnType<typeof createCore>;
