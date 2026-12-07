import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { z } from "zod";

export const providerSchema = z.enum([
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "ollama",
  "lmstudio",
  "openai_compatible",
]);
export type Provider = z.infer<typeof providerSchema>;

export interface ProviderInfo {
  label: string;
  /** Local providers need no key; `openai_compatible` keys are optional. */
  apiKey: "required" | "optional" | "none";
  /** Pre-filled base URL; required to be set for `openai_compatible`. */
  defaultBaseUrl: string | null;
  local: boolean;
}

export const PROVIDERS: Record<Provider, ProviderInfo> = {
  anthropic: { label: "Anthropic", apiKey: "required", defaultBaseUrl: null, local: false },
  openai: { label: "OpenAI", apiKey: "required", defaultBaseUrl: null, local: false },
  google: { label: "Google Gemini", apiKey: "required", defaultBaseUrl: null, local: false },
  openrouter: { label: "OpenRouter", apiKey: "required", defaultBaseUrl: "https://openrouter.ai/api/v1", local: false },
  ollama: { label: "Ollama (local)", apiKey: "none", defaultBaseUrl: "http://127.0.0.1:11434/v1", local: true },
  lmstudio: { label: "LM Studio (local)", apiKey: "none", defaultBaseUrl: "http://127.0.0.1:1234/v1", local: true },
  openai_compatible: { label: "Other OpenAI-compatible", apiKey: "optional", defaultBaseUrl: null, local: false },
};

export const connectionConfigSchema = z.object({
  provider: providerSchema,
  model: z.string().trim().min(1),
  baseUrl: z.url().nullable().default(null),
  apiKey: z.string().trim().min(1).nullable().default(null),
});
export type ConnectionConfig = z.infer<typeof connectionConfigSchema>;

export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

function baseUrlFor({ provider, baseUrl }: ConnectionConfig): string | undefined {
  const url = baseUrl ?? PROVIDERS[provider].defaultBaseUrl;
  return url ?? undefined;
}

/** Builds an AI SDK model for any supported provider. This is the only place vendor SDKs are touched. */
export function createLanguageModel(config: ConnectionConfig): LanguageModel {
  const info = PROVIDERS[config.provider];
  if (info.apiKey === "required" && !config.apiKey) throw new LlmConfigError(`${info.label} needs an API key`);
  const apiKey = config.apiKey ?? undefined;
  const baseURL = baseUrlFor(config);

  switch (config.provider) {
    case "anthropic":
      return createAnthropic({ apiKey, baseURL })(config.model);
    case "openai":
      return createOpenAI({ apiKey, baseURL })(config.model);
    case "google":
      return createGoogleGenerativeAI({ apiKey, baseURL })(config.model);
    case "openrouter":
    case "ollama":
    case "lmstudio":
    case "openai_compatible": {
      if (!baseURL) throw new LlmConfigError("A base URL is required for OpenAI-compatible providers");
      return createOpenAICompatible({ name: config.provider, baseURL, apiKey, supportsStructuredOutputs: true })(
        config.model,
      );
    }
  }
}

const modelListSchema = z.object({ data: z.array(z.object({ id: z.string() })) });
const googleModelListSchema = z.object({
  models: z.array(z.object({ name: z.string(), supportedGenerationMethods: z.array(z.string()).optional() })),
});

/** Lists model ids the connection can use, so the UI can offer a picker instead of a free-text field. */
export async function listModels(config: Omit<ConnectionConfig, "model">, fetchFn = fetch): Promise<string[]> {
  const info = PROVIDERS[config.provider];
  if (info.apiKey === "required" && !config.apiKey) throw new LlmConfigError(`${info.label} needs an API key`);
  const key = config.apiKey ?? "";
  let url: string;
  let headers: Record<string, string> = {};

  switch (config.provider) {
    case "anthropic":
      url = `${config.baseUrl ?? "https://api.anthropic.com/v1"}/models?limit=100`;
      headers = { "x-api-key": key, "anthropic-version": "2023-06-01" };
      break;
    case "google": {
      url = `${config.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta"}/models?pageSize=200`;
      headers = { "x-goog-api-key": key };
      const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Listing models failed: HTTP ${res.status}`);
      return googleModelListSchema
        .parse(await res.json())
        .models.filter((m) => m.supportedGenerationMethods?.includes("generateContent") ?? true)
        .map((m) => m.name.replace(/^models\//, ""));
    }
    default: {
      const base =
        config.provider === "openai"
          ? (config.baseUrl ?? "https://api.openai.com/v1")
          : baseUrlFor({ ...config, model: "" });
      if (!base) throw new LlmConfigError("A base URL is required for OpenAI-compatible providers");
      url = `${base.replace(/\/$/, "")}/models`;
      if (key) headers = { authorization: `Bearer ${key}` };
    }
  }

  const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Listing models failed: HTTP ${res.status}`);
  return modelListSchema
    .parse(await res.json())
    .data.map((m) => m.id)
    .sort();
}
