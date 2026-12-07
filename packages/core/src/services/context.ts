import type { Db } from "../db/client.ts";
import type { EventBus } from "../events.ts";
import type { ChangeSource } from "../schemas/common.ts";

export interface ServiceDeps {
  db: Db;
  bus: EventBus;
}

/** Passed to every write so the change log knows who made it. */
export interface WriteContext {
  source: ChangeSource;
}

/** Transaction handle; Drizzle's better-sqlite3 transactions share the query API of `Db`. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
