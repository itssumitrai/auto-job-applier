import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestCore } from "../testing.ts";
import { InvalidDocumentError } from "./documents.ts";

let core: ReturnType<typeof createTestCore>;

beforeEach(() => {
  core = createTestCore();
});

afterEach(() => {
  core.cleanup();
});

const pdf = (text: string) => ({
  kind: "resume" as const,
  filename: "resume.pdf",
  mimeType: "application/pdf",
  content: Buffer.from(`%PDF-1.4 ${text}`),
});

describe("documents", () => {
  it("stores files content-addressed and makes the first of a kind the default", () => {
    const a = core.documents.add(pdf("a"), { source: "web" });
    const b = core.documents.add(pdf("b"), { source: "web" });
    expect(a.isDefault).toBe(true);
    expect(b.isDefault).toBe(false);
    expect(readFileSync(a.storagePath, "utf8")).toBe("%PDF-1.4 a");
    expect(a.storagePath).toContain(a.sha256);
    expect(core.documents.getDefault("resume")?.id).toBe(a.id);
  });

  it("switches the default within a kind", () => {
    const a = core.documents.add(pdf("a"), { source: "web" });
    const b = core.documents.add(pdf("b"), { source: "web" });
    core.documents.update(b.id, { isDefault: true }, { source: "web" });
    expect(core.documents.get(a.id).isDefault).toBe(false);
    expect(core.documents.getDefault("resume")?.id).toBe(b.id);
  });

  it("rejects unsupported, empty and oversized files", () => {
    expect(() => core.documents.add({ ...pdf("x"), mimeType: "image/png" }, { source: "web" })).toThrow(
      InvalidDocumentError,
    );
    expect(() => core.documents.add({ ...pdf(""), content: Buffer.alloc(0) }, { source: "web" })).toThrow(
      InvalidDocumentError,
    );
    expect(() =>
      core.documents.add({ ...pdf(""), content: Buffer.alloc(10 * 1024 * 1024 + 1) }, { source: "web" }),
    ).toThrow(InvalidDocumentError);
  });

  it("keeps a shared file until its last document is removed", () => {
    const a = core.documents.add(pdf("same"), { source: "web" });
    const b = core.documents.add(pdf("same"), { source: "web" });
    core.documents.remove(a.id, { source: "web" });
    expect(existsSync(b.storagePath)).toBe(true);
    core.documents.remove(b.id, { source: "web" });
    expect(existsSync(b.storagePath)).toBe(false);
  });
});

describe("settings", () => {
  it("returns defaults and merges updates", () => {
    expect(core.settings.get("app").dryRun).toBe(false);
    expect(core.settings.get("preferences").dailyApplicationCap).toBe(25);

    core.settings.update("preferences", { targetTitles: ["Backend Engineer"] }, { source: "web" });
    const prefs = core.settings.update("preferences", { workplaceTypes: ["remote"] }, { source: "mcp" });
    expect(prefs).toMatchObject({ targetTitles: ["Backend Engineer"], workplaceTypes: ["remote"] });
    expect(core.changeLog.list({ entity: "preferences" })).toHaveLength(2);
  });

  it("keeps EEO opt-out by default", () => {
    expect(core.settings.get("eeo")).toMatchObject({ optIn: false, gender: null, raceEthnicity: [] });
  });

  it("validates values", () => {
    expect(() => core.settings.update("preferences", { dailyApplicationCap: 0 }, { source: "web" })).toThrow();
  });
});
