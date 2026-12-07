import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createLlmClient, extractJson, LlmOutputError } from "./client.ts";
import { testConnection } from "./connection-test.ts";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** A mock model that replies with each string in turn (repeating the last). */
function mockModel(replies: string[]) {
  const prompts: unknown[] = [];
  let call = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(options.prompt);
      const text = replies[Math.min(call++, replies.length - 1)] ?? "";
      return {
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: undefined },
        usage,
        warnings: [],
      };
    },
  });
  return { model, prompts, calls: () => call };
}

const schema = z.object({ name: z.string(), years: z.number() });

describe("extractJson", () => {
  it("handles fenced and prose-wrapped JSON", () => {
    expect(extractJson('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a": {"b": 2}} hope that helps')).toEqual({ a: { b: 2 } });
    expect(() => extractJson("no json")).toThrow(SyntaxError);
  });
});

describe("generateObject", () => {
  it("uses native structured output when the reply is valid", async () => {
    const { model, calls } = mockModel(['{"name":"Ada","years":7}']);
    const result = await createLlmClient(model).generateObject(schema, { prompt: "x" });
    expect(result).toEqual({ name: "Ada", years: 7 });
    expect(calls()).toBe(1);
  });

  it("falls back to prompted JSON and repairs once", async () => {
    const { model, calls } = mockModel(["not json", 'Here: {"name":"Ada"}', '{"name":"Ada","years":3}']);
    const result = await createLlmClient(model).generateObject(schema, { prompt: "x" });
    expect(result).toEqual({ name: "Ada", years: 3 });
    expect(calls()).toBe(3);
  });

  it("gives up with the raw reply after the repair attempt", async () => {
    const { model } = mockModel(["nope"]);
    await expect(createLlmClient(model).generateObject(schema, { prompt: "x" })).rejects.toBeInstanceOf(LlmOutputError);
  });

  it("does not retry via prompting when the provider call itself fails", async () => {
    let calls = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        calls++;
        throw new Error("ECONNREFUSED");
      },
    });
    await expect(createLlmClient(model).generateObject(schema, { prompt: "x" })).rejects.toThrow("ECONNREFUSED");
    expect(calls).toBe(1);
  });
});

describe("testConnection", () => {
  it("reports capabilities", async () => {
    const { model } = mockModel(["pong", '{"ok":true,"answer":5}']);
    const result = await testConnection(createLlmClient(model));
    expect(result).toMatchObject({ ok: true, capabilities: { text: true, structuredOutput: true }, error: null });
  });

  it("reports failures without throwing", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("401 invalid key");
      },
    });
    const result = await testConnection(createLlmClient(model));
    expect(result.ok).toBe(false);
    expect(result.error).toContain("invalid key");
  });
});
