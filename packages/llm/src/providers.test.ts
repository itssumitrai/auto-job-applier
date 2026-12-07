import { describe, expect, it } from "vitest";
import { createLanguageModel, LlmConfigError, listModels } from "./providers.ts";

describe("createLanguageModel", () => {
  it("builds models for every provider", () => {
    expect(createLanguageModel({ provider: "anthropic", model: "m", apiKey: "k", baseUrl: null })).toBeTruthy();
    expect(createLanguageModel({ provider: "ollama", model: "llama", apiKey: null, baseUrl: null })).toBeTruthy();
  });

  it("requires keys and base URLs where needed", () => {
    expect(() => createLanguageModel({ provider: "openai", model: "m", apiKey: null, baseUrl: null })).toThrow(
      LlmConfigError,
    );
    expect(() =>
      createLanguageModel({ provider: "openai_compatible", model: "m", apiKey: null, baseUrl: null }),
    ).toThrow(LlmConfigError);
  });
});

describe("listModels", () => {
  it("reads OpenAI-compatible /models from the provider's default base URL", async () => {
    const seen: string[] = [];
    const fakeFetch = (async (url: string) => {
      seen.push(url);
      return new Response(JSON.stringify({ data: [{ id: "qwen3" }, { id: "llama3.3" }] }));
    }) as typeof fetch;
    const models = await listModels({ provider: "ollama", apiKey: null, baseUrl: null }, fakeFetch);
    expect(models).toEqual(["llama3.3", "qwen3"]);
    expect(seen).toEqual(["http://127.0.0.1:11434/v1/models"]);
  });

  it("strips the models/ prefix for Google", async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          models: [
            { name: "models/gemini-x", supportedGenerationMethods: ["generateContent"] },
            { name: "models/embed-y", supportedGenerationMethods: ["embedContent"] },
          ],
        }),
      )) as unknown as typeof fetch;
    expect(await listModels({ provider: "google", apiKey: "k", baseUrl: null }, fakeFetch)).toEqual(["gemini-x"]);
  });
});
