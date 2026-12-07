import { readFileSync } from "node:fs";
import { createTestCore } from "@aja/core/testing";
import { createLlmClient } from "@aja/llm";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { extractResumeText, UnsupportedResumeError } from "./extract.ts";
import { heuristicParse } from "./heuristics.ts";
import { parseResume } from "./parse.ts";
import { applyImport, buildImportPlan, defaultSelection, toImport } from "./plan.ts";
import { emptyParsedResume, type ParsedResume } from "./schema.ts";
import { makePdf } from "./test-pdf.ts";

const sample = readFileSync(new URL("./fixtures/sample-resume.txt", import.meta.url), "utf8");

const llmResume: ParsedResume = {
  ...emptyParsedResume(),
  firstName: "Ada",
  lastName: "Lovelace",
  email: null,
  city: "London",
  country: "UK",
  headline: "Backend engineer",
  experience: [
    {
      company: "Analytical Engines Ltd",
      title: "Senior Software Engineer",
      location: "London",
      startDate: "2021-01",
      endDate: null,
      isCurrent: true,
      description: null,
      highlights: ["Led migration of the billing platform to event sourcing"],
    },
    {
      company: "Babbage & Co",
      title: "Software Engineer",
      location: null,
      startDate: "2017",
      endDate: "Dec 2020",
      isCurrent: false,
      description: null,
      highlights: [],
    },
  ],
  skills: [
    { name: "TypeScript", category: "Languages" },
    { name: "", category: null },
  ],
  languages: [
    { name: "English", proficiency: "native" },
    { name: "French", proficiency: null },
  ],
};

function mockLlm(reply: unknown) {
  const model = new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(reply) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });
  return createLlmClient(model);
}

describe("extractResumeText", () => {
  it("reads PDFs", async () => {
    const text = await extractResumeText(makePdf(["Ada Lovelace", "ada@example.com"]), "application/pdf");
    expect(text).toContain("Ada Lovelace");
    expect(text).toContain("ada@example.com");
  });

  it("reads text and normalizes whitespace", async () => {
    expect(await extractResumeText(Buffer.from("a  \t b\r\n\n\n\nc"), "text/plain")).toBe("a b\n\nc");
  });

  it("rejects other types", async () => {
    await expect(extractResumeText(Buffer.from("x"), "image/png")).rejects.toBeInstanceOf(UnsupportedResumeError);
  });
});

describe("heuristicParse", () => {
  it("finds contact details and the name line", () => {
    const parsed = heuristicParse(sample);
    expect(parsed).toMatchObject({
      firstName: "Ada",
      middleName: "M",
      lastName: "Lovelace",
      email: "ada@example.com",
      phone: "+44 20 7946 0958",
      linkedin: "https://linkedin.com/in/ada-lovelace",
      github: "https://github.com/adal",
    });
  });
});

describe("parseResume", () => {
  it("falls back to heuristics without an LLM", async () => {
    const result = await parseResume(sample);
    expect(result.method).toBe("heuristic");
    expect(result.resume.email).toBe("ada@example.com");
  });

  it("uses the LLM and fills contact gaps from heuristics", async () => {
    const result = await parseResume(sample, mockLlm(llmResume));
    expect(result.method).toBe("llm");
    expect(result.resume.headline).toBe("Backend engineer");
    expect(result.resume.email).toBe("ada@example.com");
  });
});

describe("toImport", () => {
  it("sanitizes dates and drops invalid items", () => {
    const imp = toImport(llmResume);
    expect(imp.items.experience[1]?.endDate).toBeNull();
    expect(imp.items.skill.map((s) => s.name)).toEqual(["TypeScript"]);
    expect(imp.items.language.map((l) => l.name)).toEqual(["English"]);
    expect(imp.profile.address).toMatchObject({ city: "London", country: "UK" });
    expect(imp.profile).not.toHaveProperty("email");
  });
});

describe("import plan", () => {
  let core: ReturnType<typeof createTestCore>;
  beforeEach(() => {
    core = createTestCore();
  });
  afterEach(() => {
    core.cleanup();
  });

  it("flags locked fields and duplicates, and applies only the selection", () => {
    core.profile.update(
      { firstName: "Augusta", address: { ...core.profile.get().address, line1: "1 St James's Sq" } },
      { source: "web" },
    );
    core.items.create("skill", { name: "typescript" }, { source: "web" });

    const imp = toImport(llmResume);
    const plan = buildImportPlan(core, imp);
    expect(plan.profile.find((p) => p.field === "firstName")).toMatchObject({ locked: true, current: "Augusta" });
    // Nested objects fill gaps without wiping the existing street address.
    expect(plan.profile.find((p) => p.field === "address")?.proposed).toMatchObject({
      line1: "1 St James's Sq",
      city: "London",
    });
    expect(plan.items.skill[0]?.duplicateOf).not.toBeNull();

    const selection = defaultSelection(plan);
    expect(selection.profileFields).not.toContain("firstName");
    expect(selection.profileFields).not.toContain("address");
    expect(selection.items.skill).toEqual([]);

    const outcome = applyImport(core, imp, selection);
    expect(outcome.createdItems).toBe(3); // 2 experience + 1 language
    expect(core.profile.get().firstName).toBe("Augusta");
    expect(core.profile.get().lastName).toBe("Lovelace");
    expect(core.changeLog.list({ entity: "experience" }).every((e) => e.source === "resume_import")).toBe(true);

    applyImport(core, imp, { profileFields: ["firstName"], items: {} });
    expect(core.profile.get().firstName).toBe("Ada");
  });
});
