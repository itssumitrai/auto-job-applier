import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChangeEvent } from "./events.ts";
import { NotFoundError } from "./services/items.ts";
import { createTestCore } from "./testing.ts";

let core: ReturnType<typeof createTestCore>;

beforeEach(() => {
  core = createTestCore();
});

afterEach(() => {
  core.cleanup();
});

describe("profile", () => {
  it("returns an empty profile before anything is saved", () => {
    const profile = core.profile.get();
    expect(profile.firstName).toBeNull();
    expect(profile.workAuthorization).toEqual([]);
    expect(profile.links.other).toEqual([]);
  });

  it("updates fields, logs each change, and emits an event", () => {
    const events: ChangeEvent[] = [];
    core.bus.on("change", (e) => events.push(e));

    const result = core.profile.update({ firstName: "Ada", email: "ada@example.com" }, { source: "mcp" });

    expect(result.changed.sort()).toEqual(["email", "firstName"]);
    expect(core.profile.get().firstName).toBe("Ada");
    const log = core.changeLog.list({ entity: "profile" });
    expect(log.map((e) => e.field).sort()).toEqual(["email", "firstName"]);
    expect(log.every((e) => e.source === "mcp")).toBe(true);
    expect(events).toEqual([{ entity: "profile", entityId: "1", action: "update", source: "mcp" }]);
  });

  it("does not log or emit when nothing changed", () => {
    core.profile.update({ firstName: "Ada" }, { source: "web" });
    const result = core.profile.update({ firstName: "Ada" }, { source: "web" });
    expect(result.changed).toEqual([]);
    expect(core.changeLog.list()).toHaveLength(1);
  });

  it("protects manually edited fields from resume imports unless overridden", () => {
    core.profile.update({ phone: "+1 555 0100" }, { source: "web" });

    const imported = core.profile.update({ phone: "000", headline: "Engineer" }, { source: "resume_import" });
    expect(imported.skipped).toEqual(["phone"]);
    expect(imported.changed).toEqual(["headline"]);
    expect(core.profile.get().phone).toBe("+1 555 0100");

    core.profile.update({ phone: "000" }, { source: "resume_import", overrideLocked: true });
    expect(core.profile.get().phone).toBe("000");
  });

  it("leaves omitted fields untouched", () => {
    core.profile.update({ firstName: "Ada", lastName: "Lovelace" }, { source: "web" });
    core.profile.update({ firstName: "Augusta" }, { source: "web" });
    expect(core.profile.get()).toMatchObject({ firstName: "Augusta", lastName: "Lovelace" });
  });

  it("rejects invalid values", () => {
    expect(() => core.profile.update({ email: "not-an-email" }, { source: "web" })).toThrow();
  });
});

describe("items", () => {
  it("creates, lists in order, updates and removes", () => {
    const a = core.items.create("experience", { company: "Acme", title: "Engineer" }, { source: "web" });
    const b = core.items.create("experience", { company: "Globex", title: "Senior Engineer" }, { source: "web" });
    expect(core.items.list("experience").map((i) => i.id)).toEqual([a.id, b.id]);
    expect(a.data.highlights).toEqual([]);

    core.items.reorder("experience", [b.id, a.id], { source: "web" });
    expect(core.items.list("experience").map((i) => i.id)).toEqual([b.id, a.id]);

    const updated = core.items.update("experience", a.id, { isCurrent: true }, { source: "mcp" });
    expect(updated.data).toMatchObject({ company: "Acme", isCurrent: true });

    core.items.remove("experience", a.id, { source: "web" });
    expect(() => core.items.get("experience", a.id)).toThrow(NotFoundError);
    expect(core.changeLog.list({ entity: "experience" }).map((e) => e.action)).toEqual([
      "delete",
      "update",
      "create",
      "create",
    ]);
  });

  it("keeps kinds separate and validates per kind", () => {
    core.items.create("skill", { name: "TypeScript", years: 6 }, { source: "web" });
    expect(core.items.list("experience")).toEqual([]);
    expect(() => core.items.create("language", { name: "French", proficiency: "fluent" }, { source: "web" })).toThrow();
  });
});

describe("answers", () => {
  it("upserts by normalized question within a scope", () => {
    const first = core.answers.save(
      { question: "Do you require visa sponsorship?", answer: false, answerType: "boolean" },
      { source: "mcp" },
    );
    const second = core.answers.save(
      { question: "Do you require Visa Sponsorship? *", answer: true, answerType: "boolean" },
      { source: "web" },
    );
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.answer.id).toBe(first.answer.id);
    expect(core.answers.list()).toHaveLength(1);
    expect(core.answers.get(first.answer.id).answer).toBe(true);
  });

  it("prefers a company-scoped answer over the global one", () => {
    core.answers.save({ question: "Why do you want to work here?", answer: "Generic" }, { source: "web" });
    core.answers.save(
      { question: "Why do you want to work here?", answer: "Love Acme", scope: "company", company: "Acme Inc." },
      { source: "web" },
    );
    expect(core.answers.findExact("why do you want to work here", "ACME")?.answer).toBe("Love Acme");
    expect(core.answers.findExact("Why do you want to work here?", "Globex")?.answer).toBe("Generic");
    expect(core.answers.findExact("Why do you want to work here?")?.answer).toBe("Generic");
  });

  it("searches exact first, then similar wording, excluding other companies", () => {
    core.answers.save(
      { question: "Do you require visa sponsorship?", answer: false, answerType: "boolean" },
      { source: "web" },
    );
    core.answers.save({ question: "What is your notice period?", answer: "2 weeks" }, { source: "web" });
    core.answers.save(
      { question: "Will you now or in the future require sponsorship for employment visa status?", answer: "no" },
      { source: "web" },
    );
    core.answers.save({ question: "Why Acme?", answer: "x", scope: "company", company: "Acme" }, { source: "web" });

    const exact = core.answers.search("Do you require visa sponsorship? *");
    expect(exact[0]).toMatchObject({ match: "exact", score: 1 });
    expect(exact.map((m) => m.answer.question)).not.toContain("What is your notice period?");

    const similar = core.answers.search("Do you need visa sponsorship to work here?");
    expect(similar[0]?.match).toBe("similar");
    expect(similar[0]?.answer.question).toBe("Do you require visa sponsorship?");

    expect(core.answers.search("Why Acme?", { company: "Globex" })).toEqual([]);
    expect(core.answers.search("Why Acme?", { company: "Acme Inc" })[0]?.match).toBe("exact");
  });

  it("requires a company for company scope", () => {
    expect(() => core.answers.save({ question: "Q", answer: "A", scope: "company" }, { source: "web" })).toThrow();
  });

  it("finds by canonical key, tracks usage, updates and removes", () => {
    const { answer } = core.answers.save(
      {
        question: "Are you authorized to work in the US?",
        answer: true,
        answerType: "boolean",
        canonicalKey: "work_auth.us",
      },
      { source: "web" },
    );
    expect(core.answers.findByCanonicalKey("work_auth.us")?.id).toBe(answer.id);

    core.answers.markUsed(answer.id);
    expect(core.answers.get(answer.id).useCount).toBe(1);

    const updated = core.answers.update(answer.id, { tags: ["legal"] }, { source: "web" });
    expect(updated.tags).toEqual(["legal"]);

    core.answers.remove(answer.id, { source: "web" });
    expect(() => core.answers.get(answer.id)).toThrow(NotFoundError);
  });
});
