import { type Db, openDb } from "./db/client.ts";
import { EventBus } from "./events.ts";
import { createAnswersService } from "./services/answers.ts";
import { createChangeLogService } from "./services/change-log.ts";
import { createDocumentsService } from "./services/documents.ts";
import { createItemsService } from "./services/items.ts";
import { createJobsService } from "./services/jobs.ts";
import { createLlmConnectionsService } from "./services/llm-connections.ts";
import { createProfileService } from "./services/profile.ts";
import { createQuestionsService } from "./services/questions.ts";
import { createScanSourcesService } from "./services/scan-sources.ts";
import { createSettingsService } from "./services/settings.ts";

export interface CoreOptions {
  /** SQLite file path, or `:memory:` in tests. */
  dbPath: string;
  /** Directory for uploaded documents. */
  filesDir: string;
}

/** All domain services wired to one database and event bus. Apps create exactly one per process. */
export function createCore({ dbPath, filesDir }: CoreOptions) {
  const { db, close } = openDb(dbPath);
  const bus = new EventBus();
  const deps = { db, bus };
  const changeLog = createChangeLogService(deps);
  const answers = createAnswersService(deps, changeLog);

  return {
    db: db as Db,
    bus,
    close,
    changeLog,
    profile: createProfileService(deps, changeLog),
    items: createItemsService(deps, changeLog),
    answers,
    questions: createQuestionsService(deps, changeLog, answers),
    settings: createSettingsService(deps, changeLog),
    documents: createDocumentsService(deps, changeLog, filesDir),
    llmConnections: createLlmConnectionsService(deps, changeLog),
    jobs: createJobsService(deps, changeLog),
    scanSources: createScanSourcesService(deps, changeLog),
  };
}

export type Core = ReturnType<typeof createCore>;
