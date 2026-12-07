import { EventEmitter } from "node:events";
import type { ChangeSource } from "./schemas/common.ts";

export interface ChangeEvent {
  entity: string;
  entityId: string;
  action: "create" | "update" | "delete";
  source: ChangeSource;
}

interface EventMap {
  change: [ChangeEvent];
}

/** In-process bus that lets the Hub push live updates (SSE) to the web UI after any write. */
export class EventBus extends EventEmitter<EventMap> {}
