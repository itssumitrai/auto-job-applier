import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { AnswerScope, AnswerType, AnswerValue } from "../schemas/answers.ts";
import type { ChangeSource } from "../schemas/common.ts";
import type { ItemKind } from "../schemas/items.ts";
import type { ApplicationStatus, ImportItem, JobSource, JobStatus } from "../schemas/jobs.ts";
import type { ScanResult, ScanSourceType } from "../schemas/scan.ts";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

/**
 * Singleton row (id = 1). `data` is validated by `profileSchema` on every read and write, so adding a profile field
 * needs no migration. `lockedFields` lists fields the user edited by hand, which resume imports must not overwrite.
 */
export const profile = sqliteTable("profile", {
  id: integer("id").primaryKey(),
  data: text("data", { mode: "json" }).notNull().$type<Record<string, unknown>>(),
  lockedFields: text("locked_fields", { mode: "json" }).notNull().$type<string[]>().default(sql`'[]'`),
  updatedAt: updatedAt(),
});

/** List-shaped profile sections (experience, education, …); `data` is validated by `itemSchemas[kind]`. */
export const profileItems = sqliteTable(
  "profile_items",
  {
    id: id(),
    kind: text("kind").notNull().$type<ItemKind>(),
    data: text("data", { mode: "json" }).notNull().$type<Record<string, unknown>>(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("profile_items_kind_idx").on(t.kind, t.sortOrder)],
);

export const documents = sqliteTable("documents", {
  id: id(),
  kind: text("kind").notNull().$type<"resume" | "cover_letter" | "transcript" | "other">(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  storagePath: text("storage_path").notNull(),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  parsedText: text("parsed_text"),
  createdAt: createdAt(),
});

/** The answer bank: every form question the user has answered, reusable across applications. */
export const answers = sqliteTable(
  "answers",
  {
    id: id(),
    question: text("question").notNull(),
    normalizedKey: text("normalized_key").notNull(),
    canonicalKey: text("canonical_key"),
    answer: text("answer", { mode: "json" }).notNull().$type<AnswerValue>(),
    answerType: text("answer_type").notNull().$type<AnswerType>(),
    scope: text("scope").notNull().$type<AnswerScope>(),
    /** Normalized company name for `company` scope, '' for `global` (keeps the unique index simple). */
    scopeRef: text("scope_ref").notNull().default(""),
    tags: text("tags", { mode: "json" }).notNull().$type<string[]>().default(sql`'[]'`),
    source: text("source").notNull().$type<ChangeSource>(),
    useCount: integer("use_count").notNull().default(0),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("answers_key_scope_uq").on(t.normalizedKey, t.scope, t.scopeRef),
    index("answers_canonical_idx").on(t.canonicalKey),
  ],
);

/** Questions the LLM could not answer during unattended runs; answered from the web inbox. */
export const pendingQuestions = sqliteTable(
  "pending_questions",
  {
    id: id(),
    question: text("question").notNull(),
    normalizedKey: text("normalized_key").notNull(),
    fieldType: text("field_type").notNull(),
    options: text("options", { mode: "json" }).notNull().$type<string[]>().default(sql`'[]'`),
    jobId: text("job_id"),
    company: text("company"),
    status: text("status").notNull().$type<"open" | "answered" | "dismissed">().default("open"),
    answerId: text("answer_id").references(() => answers.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("pending_questions_status_idx").on(t.status)],
);

/** Audit trail of every change to user data, so LLM-made edits are visible and revertible. */
export const changeLog = sqliteTable(
  "change_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull().$type<"create" | "update" | "delete">(),
    field: text("field"),
    oldValue: text("old_value", { mode: "json" }).$type<unknown>(),
    newValue: text("new_value", { mode: "json" }).$type<unknown>(),
    source: text("source").notNull().$type<ChangeSource>(),
    createdAt: createdAt(),
  },
  (t) => [index("change_log_entity_idx").on(t.entity, t.entityId), index("change_log_created_idx").on(t.createdAt)],
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull().$type<unknown>(),
  updatedAt: updatedAt(),
});

/** LLMs the user connected. API keys live in the OS keychain; `secretRef` is the keychain account name. */
export const llmConnections = sqliteTable("llm_connections", {
  id: id(),
  name: text("name").notNull(),
  provider: text("provider").notNull(),
  baseUrl: text("base_url"),
  model: text("model").notNull(),
  secretRef: text("secret_ref"),
  capabilities: text("capabilities", { mode: "json" }).notNull().$type<Record<string, boolean>>().default(sql`'{}'`),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  lastTestedAt: integer("last_tested_at", { mode: "timestamp_ms" }),
  lastTestOk: integer("last_test_ok", { mode: "boolean" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A set of links the user added together (single link, bulk paste, file import). */
export const importBatches = sqliteTable("import_batches", {
  id: id(),
  label: text("label"),
  status: text("status").notNull().$type<"processing" | "done">().default("processing"),
  /** One entry per link with its outcome; small (hundreds of links at most), so JSON is simpler than a table. */
  items: text("items", { mode: "json" }).notNull().$type<ImportItem[]>().default(sql`'[]'`),
  createdAt: createdAt(),
});

/** Jobs to apply to: added by the user or found by a scanner. */
export const jobs = sqliteTable(
  "jobs",
  {
    id: id(),
    source: text("source").notNull().$type<JobSource>(),
    externalId: text("external_id"),
    listingUrl: text("listing_url").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    applyUrl: text("apply_url"),
    ats: text("ats"),
    title: text("title"),
    company: text("company"),
    location: text("location"),
    remote: integer("remote", { mode: "boolean" }),
    salaryText: text("salary_text"),
    description: text("description"),
    /** Normalized company + title + location, to spot the same job posted under different URLs. */
    dedupeHash: text("dedupe_hash"),
    duplicateOf: text("duplicate_of"),
    score: real("score"),
    scoreReasons: text("score_reasons", { mode: "json" }).notNull().$type<string[]>().default(sql`'[]'`),
    status: text("status").notNull().$type<JobStatus>(),
    priority: integer("priority").notNull().default(0),
    userNotes: text("user_notes"),
    importBatchId: text("import_batch_id").references(() => importBatches.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("jobs_canonical_url_uq").on(t.canonicalUrl),
    index("jobs_queue_idx").on(t.status, t.priority, t.score),
    index("jobs_dedupe_idx").on(t.dedupeHash),
    index("jobs_batch_idx").on(t.importBatchId),
  ],
);

/** One attempt at applying to a job: what was filled and how it ended. */
export const applications = sqliteTable(
  "applications",
  {
    id: id(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    status: text("status").notNull().$type<ApplicationStatus>(),
    filledFields: text("filled_fields", { mode: "json" })
      .notNull()
      .$type<{ label: string; value: string; source?: string }[]>()
      .default(sql`'[]'`),
    notes: text("notes"),
    startedAt: integer("started_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("applications_job_idx").on(t.jobId)],
);

/** Job boards to scan on a schedule. */
export const scanSources = sqliteTable(
  "scan_sources",
  {
    id: id(),
    type: text("type").notNull().$type<ScanSourceType>(),
    board: text("board").notNull(),
    label: text("label"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    intervalHours: integer("interval_hours").notNull().default(12),
    lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
    lastResult: text("last_result", { mode: "json" }).$type<ScanResult>(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("scan_sources_board_uq").on(t.type, t.board)],
);
