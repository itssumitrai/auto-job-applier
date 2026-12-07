/** Response shapes of the Hub API. Row types come from core (type-only imports, nothing server-side is bundled). */
import type {
  Answer,
  Application,
  ChangeEvent,
  ImportBatch,
  ImportOutcome,
  Item,
  ItemKind,
  Job,
  JobStatus,
  LlmConnection,
  PendingQuestion,
  Profile,
  ProfileField,
  ScanSource,
  StoredDocument,
} from "@aja/core";

export type { Answer, ChangeEvent, ImportOutcome, Item, ItemKind, JobStatus, Profile, ProfileField };

/** JSON turns Dates into strings. */
type Jsonified<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };

export type AnswerDto = Jsonified<Answer>;
export type ItemDto<K extends ItemKind = ItemKind> = Jsonified<Item<K>>;

export interface ProfileStateDto {
  profile: Profile;
  lockedFields: ProfileField[];
  updatedAt: string | null;
}

export type DocumentDto = Jsonified<Omit<StoredDocument, "storagePath" | "parsedText">> & { hasParsedText: boolean };

export type LlmConnectionDto = Jsonified<Omit<LlmConnection, "secretRef">> & { hasApiKey: boolean };

export interface ProviderInfo {
  label: string;
  apiKey: "required" | "optional" | "none";
  defaultBaseUrl: string | null;
  local: boolean;
}

export interface ConnectionTestDto {
  result: {
    ok: boolean;
    latencyMs: number;
    capabilities: { text: boolean; structuredOutput: boolean };
    error: string | null;
  };
  connection: LlmConnectionDto;
}

export interface ProfileFieldProposal {
  field: ProfileField;
  current: unknown;
  proposed: unknown;
  locked: boolean;
}

export interface ItemProposal {
  index: number;
  data: Record<string, unknown>;
  duplicateOf: string | null;
}

export interface ImportSelection {
  profileFields: ProfileField[];
  items: Partial<Record<ItemKind, number[]>>;
}

export interface ParseResponse {
  method: "llm" | "heuristic";
  llmConnection: { id: string; name: string } | null;
  warning: string | null;
  import: unknown;
  plan: { profile: ProfileFieldProposal[]; items: Record<ItemKind, ItemProposal[]> };
  defaultSelection: ImportSelection;
}

export type JobDto = Jsonified<Job>;
export type ApplicationDto = Jsonified<Application>;
export type JobDetailDto = JobDto & { applications: ApplicationDto[] };
export type ImportBatchDto = Jsonified<ImportBatch> & { counts?: Partial<Record<JobStatus, number>> };
export type PendingQuestionDto = Jsonified<PendingQuestion>;
export type ScanSourceDto = Jsonified<ScanSource>;
