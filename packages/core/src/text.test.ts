import { describe, expect, it } from "vitest";
import { normalizeCompany, normalizeQuestion } from "./text.ts";

describe("normalizeQuestion", () => {
  it("ignores case, punctuation, required markers and extra whitespace", () => {
    expect(normalizeQuestion("  Are you legally authorized to work in the U.S.? *")).toBe(
      "are you legally authorized to work in the u s",
    );
    expect(normalizeQuestion("LinkedIn Profile (required)")).toBe("linkedin profile");
  });

  it("strips diacritics", () => {
    expect(normalizeQuestion("Résumé")).toBe("resume");
  });
});

describe("normalizeCompany", () => {
  it("drops legal suffixes", () => {
    expect(normalizeCompany("Acme, Inc.")).toBe("acme");
    expect(normalizeCompany("Globex Corporation")).toBe("globex");
  });
});
