import type { AppSettings, Eeo, Preferences, ProfilePatch } from "@aja/core/schemas";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.ts";
import type {
  AnswerDto,
  ConnectionTestDto,
  DocumentDto,
  ImportBatchDto,
  ImportSelection,
  ItemDto,
  ItemKind,
  JobDto,
  JobStatus,
  LlmConnectionDto,
  ParseResponse,
  PendingQuestionDto,
  ProfileStateDto,
  ProviderInfo,
  ScanSourceDto,
} from "./types.ts";

export const keys = {
  profile: ["profile"] as const,
  items: (kind: ItemKind) => ["items", kind] as const,
  answers: (filters: object = {}) => ["answers", filters] as const,
  documents: ["documents"] as const,
  preferences: ["preferences"] as const,
  settings: ["settings"] as const,
  eeo: ["eeo"] as const,
  llmProviders: ["llm", "providers"] as const,
  llmConnections: ["llm", "connections"] as const,
};

/** Which cached queries a server change event invalidates. Keeps every open page showing the latest data. */
export function invalidateForEntity(client: QueryClient, entity: string): void {
  const map: Record<string, readonly unknown[]> = {
    profile: keys.profile,
    answer: ["answers"],
    document: keys.documents,
    preferences: keys.preferences,
    app: keys.settings,
    eeo: keys.eeo,
    llm_connection: keys.llmConnections,
    extension: ["extension-status"],
    job: ["jobs"],
    application: ["jobs"],
    import_batch: ["imports"],
    scan_source: ["scan-sources"],
    pending_question: ["questions"],
  };
  const key = map[entity] ?? ["items", entity];
  void client.invalidateQueries({ queryKey: key });
}

// Profile

export const useProfile = () =>
  useQuery({ queryKey: keys.profile, queryFn: () => api<ProfileStateDto>("/api/profile") });

export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: ProfilePatch) => api<ProfileStateDto>("/api/profile", { method: "PATCH", json: patch }),
    onSuccess: (data) => client.setQueryData(keys.profile, data),
  });
}

// Items

export const useItems = <K extends ItemKind>(kind: K) =>
  useQuery({ queryKey: keys.items(kind), queryFn: () => api<ItemDto<K>[]>(`/api/items/${kind}`) });

export function useItemMutations(kind: ItemKind) {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: keys.items(kind) });
  return {
    create: useMutation({
      mutationFn: (data: Record<string, unknown>) => api<ItemDto>(`/api/items/${kind}`, { method: "POST", json: data }),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
        api<ItemDto>(`/api/items/${kind}/${id}`, { method: "PATCH", json: data }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api<void>(`/api/items/${kind}/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
    reorder: useMutation({
      mutationFn: (ids: string[]) => api<ItemDto[]>(`/api/items/${kind}/order`, { method: "PUT", json: { ids } }),
      onSuccess,
    }),
  };
}

// Answers

export interface AnswerFilters {
  q?: string;
  scope?: "global" | "company";
}

export const useAnswers = (filters: AnswerFilters) =>
  useQuery({
    queryKey: keys.answers(filters),
    queryFn: () => {
      const params = new URLSearchParams();
      if (filters.q) params.set("q", filters.q);
      if (filters.scope) params.set("scope", filters.scope);
      return api<AnswerDto[]>(`/api/answers?${params}`);
    },
  });

export function useAnswerMutations() {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: ["answers"] });
  return {
    save: useMutation({
      mutationFn: (input: Record<string, unknown>) =>
        api<{ answer: AnswerDto; created: boolean }>("/api/answers", { method: "POST", json: input }),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
        api<AnswerDto>(`/api/answers/${id}`, { method: "PATCH", json: patch }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api<void>(`/api/answers/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
  };
}

// Documents & resume import

export const useDocuments = () =>
  useQuery({ queryKey: keys.documents, queryFn: () => api<DocumentDto[]>("/api/documents") });

export function useDocumentMutations() {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: keys.documents });
  return {
    upload: useMutation({
      mutationFn: ({ file, kind }: { file: File; kind: string }) => {
        const form = new FormData();
        form.set("kind", kind);
        form.set("file", file);
        return api<DocumentDto>("/api/documents", { method: "POST", body: form });
      },
      onSuccess,
    }),
    setDefault: useMutation({
      mutationFn: (id: string) =>
        api<DocumentDto>(`/api/documents/${id}`, { method: "PATCH", json: { isDefault: true } }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api<void>(`/api/documents/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
  };
}

export const useParseResume = () =>
  useMutation({ mutationFn: (id: string) => api<ParseResponse>(`/api/documents/${id}/parse`, { method: "POST" }) });

export function useApplyImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { import: unknown; selection: ImportSelection }) =>
      api<{ changedFields: string[]; createdItems: number }>("/api/resume-import/apply", {
        method: "POST",
        json: body,
      }),
    onSuccess: () => client.invalidateQueries(),
  });
}

// Singleton settings documents

function useSingleton<T>(key: readonly unknown[], path: string) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: () => api<T>(path) });
  const update = useMutation({
    mutationFn: (patch: Partial<T>) => api<T>(path, { method: "PUT", json: patch }),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  return { query, update };
}

export const usePreferences = () => useSingleton<Preferences>(keys.preferences, "/api/preferences");
export const useAppSettings = () => useSingleton<AppSettings>(keys.settings, "/api/settings");
export const useEeo = () => useSingleton<Eeo>(keys.eeo, "/api/eeo");

// LLM connections

export const useProviders = () =>
  useQuery({
    queryKey: keys.llmProviders,
    queryFn: () => api<Record<string, ProviderInfo>>("/api/llm/providers"),
    staleTime: Number.POSITIVE_INFINITY,
  });

export const useLlmConnections = () =>
  useQuery({ queryKey: keys.llmConnections, queryFn: () => api<LlmConnectionDto[]>("/api/llm/connections") });

export function useLlmMutations() {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: keys.llmConnections });
  return {
    create: useMutation({
      mutationFn: (body: Record<string, unknown>) =>
        api<LlmConnectionDto>("/api/llm/connections", { method: "POST", json: body }),
      onSuccess,
    }),
    test: useMutation({
      mutationFn: (id: string) => api<ConnectionTestDto>(`/api/llm/connections/${id}/test`, { method: "POST" }),
      onSuccess,
    }),
    setDefault: useMutation({
      mutationFn: (id: string) => api<LlmConnectionDto>(`/api/llm/connections/${id}/default`, { method: "POST" }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api<void>(`/api/llm/connections/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
    listModels: useMutation({
      mutationFn: (body: Record<string, unknown>) =>
        api<{ models: string[] }>("/api/llm/models", { method: "POST", json: body }),
    }),
  };
}

// Jobs & link imports

export interface JobFilters {
  status?: JobStatus[];
  q?: string;
  batchId?: string;
}

export const useJobs = (filters: JobFilters) =>
  useQuery({
    queryKey: ["jobs", "list", filters],
    queryFn: () => {
      const params = new URLSearchParams();
      if (filters.status?.length) params.set("status", filters.status.join(","));
      if (filters.q) params.set("q", filters.q);
      if (filters.batchId) params.set("batchId", filters.batchId);
      return api<JobDto[]>(`/api/jobs?${params}`);
    },
  });

export const useJobCounts = () =>
  useQuery({
    queryKey: ["jobs", "counts"],
    queryFn: () => api<Partial<Record<JobStatus, number>>>("/api/jobs/counts"),
  });

/** Polls while the import is still processing, in case a live update is missed. */
export const useImportBatch = (id: string | null) =>
  useQuery({
    queryKey: ["imports", id],
    queryFn: () => api<ImportBatchDto>(`/api/jobs/imports/${id}`),
    enabled: id !== null,
    refetchInterval: (query) => (query.state.data?.status === "processing" ? 1500 : false),
  });

export interface ImportRequest {
  text: string;
  label?: string;
  priority?: number;
  queue?: boolean;
}

export const useImportLinks = () =>
  useMutation({
    mutationFn: (body: ImportRequest) => api<ImportBatchDto>("/api/jobs/import", { method: "POST", json: body }),
  });

export function useJobMutations() {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: ["jobs"] });
  return {
    setStatus: useMutation({
      mutationFn: ({ ids, status }: { ids: string[]; status: "queued" | "discovered" | "skipped" }) =>
        api<JobDto[]>("/api/jobs/bulk-status", { method: "POST", json: { ids, status } }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api<void>(`/api/jobs/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
  };
}

// Pending questions inbox

export const useQuestions = (status: "open" | "answered" | "dismissed" = "open") =>
  useQuery({
    queryKey: ["questions", status],
    queryFn: () => api<PendingQuestionDto[]>(`/api/questions?status=${status}`),
  });

export const useOpenQuestionCount = () =>
  useQuery({ queryKey: ["questions", "count"], queryFn: () => api<{ open: number }>("/api/questions/count") });

export function useQuestionMutations() {
  const client = useQueryClient();
  const onSuccess = () => {
    void client.invalidateQueries({ queryKey: ["questions"] });
    void client.invalidateQueries({ queryKey: ["jobs"] });
    void client.invalidateQueries({ queryKey: ["answers"] });
  };
  return {
    answer: useMutation({
      mutationFn: ({ id, answer, scope }: { id: string; answer: unknown; scope: "global" | "company" }) =>
        api<{ resolved: string[]; requeuedJobIds: string[] }>(`/api/questions/${id}/answer`, {
          method: "POST",
          json: { answer, scope },
        }),
      onSuccess,
    }),
    dismiss: useMutation({
      mutationFn: (id: string) => api<{ requeuedJobIds: string[] }>(`/api/questions/${id}/dismiss`, { method: "POST" }),
      onSuccess,
    }),
  };
}

// Job boards to scan

export const useScanSources = () =>
  useQuery({ queryKey: ["scan-sources"], queryFn: () => api<ScanSourceDto[]>("/api/scan-sources") });

export function useScanSourceMutations() {
  const client = useQueryClient();
  const onSuccess = () => {
    void client.invalidateQueries({ queryKey: ["scan-sources"] });
    void client.invalidateQueries({ queryKey: ["jobs"] });
  };
  return {
    add: useMutation({
      mutationFn: (url: string) => api<ScanSourceDto>("/api/scan-sources", { method: "POST", json: { url } }),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({ id, ...patch }: { id: string; enabled?: boolean; intervalHours?: number }) =>
        api<ScanSourceDto>(`/api/scan-sources/${id}`, { method: "PATCH", json: patch }),
      onSuccess,
    }),
    run: useMutation({
      mutationFn: (id: string) => api(`/api/scan-sources/${id}/run`, { method: "POST" }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api(`/api/scan-sources/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
  };
}
