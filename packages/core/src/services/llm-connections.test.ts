import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestCore } from "../testing.ts";

let core: ReturnType<typeof createTestCore>;
const WEB = { source: "web" } as const;
const base = { provider: "ollama", model: "qwen3", baseUrl: null, secretRef: null };

beforeEach(() => {
  core = createTestCore();
});

afterEach(() => {
  core.cleanup();
});

describe("llm connections", () => {
  it("makes the first connection the default and switches defaults", () => {
    const a = core.llmConnections.create({ ...base, name: "A" }, WEB);
    const b = core.llmConnections.create({ ...base, name: "B" }, WEB);
    expect(a.isDefault).toBe(true);
    expect(b.isDefault).toBe(false);

    core.llmConnections.setDefault(b.id, WEB);
    expect(core.llmConnections.getDefault()?.id).toBe(b.id);
    expect(core.llmConnections.get(a.id).isDefault).toBe(false);
  });

  it("promotes another connection when the default is removed", () => {
    const a = core.llmConnections.create({ ...base, name: "A" }, WEB);
    const b = core.llmConnections.create({ ...base, name: "B" }, WEB);
    core.llmConnections.remove(a.id, WEB);
    expect(core.llmConnections.getDefault()?.id).toBe(b.id);
  });

  it("never writes the secret ref to the change log and records test results", () => {
    const a = core.llmConnections.create({ ...base, name: "A", secretRef: "llm:abc" }, WEB);
    expect(JSON.stringify(core.changeLog.list())).not.toContain("llm:abc");
    const tested = core.llmConnections.recordTest(a.id, { ok: true, capabilities: { structuredOutput: true } });
    expect(tested).toMatchObject({ lastTestOk: true, capabilities: { structuredOutput: true } });
  });
});
