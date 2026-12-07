import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type CanonicalKey, classifyField, type FillContext, type FormField, planAutofill } from "@aja/form-engine";
import { describe, expect, it } from "vitest";
import { createFrameHandler } from "./handler.ts";
import { buildSnapshot, Registry } from "./snapshot.ts";

/** Real ATS pages captured as rendered DOM (see fixtures/forms/README.md). */
function load(name: string) {
  const html = readFileSync(resolve(__dirname, `../../../../fixtures/forms/${name}`), "utf8");
  document.documentElement.innerHTML = html.replace(/^<!doctype html>/i, "");
  return buildSnapshot(document, new Registry());
}

const keyOf = (fields: FormField[], label: string): CanonicalKey | null => {
  const field = fields.find((f) => f.label.startsWith(label));
  if (!field) throw new Error(`No field "${label}" in: ${fields.map((f) => f.label.slice(0, 40)).join(" | ")}`);
  return classifyField(field)?.key ?? null;
};

const ctx: FillContext = {
  profile: {
    firstName: "Ada",
    lastName: "Lovelace",
    middleName: null,
    preferredName: null,
    pronouns: null,
    email: "ada@example.com",
    phone: "+1 555 0100",
    headline: null,
    summary: null,
    address: { line1: null, line2: null, city: "Austin", region: "TX", postalCode: null, country: "United States" },
    links: { linkedin: "https://linkedin.com/in/ada", github: null, website: null, portfolio: null, other: [] },
    workAuthorization: [{ country: "United States", authorized: true, requiresSponsorship: false, status: null }],
    salaryExpectation: { min: 150000, max: null, currency: "USD", period: "year" },
    noticePeriod: null,
    earliestStartDate: null,
    willingToRelocate: null,
  },
  experience: [],
  education: [],
  eeo: {
    optIn: false,
    gender: null,
    raceEthnicity: [],
    veteranStatus: null,
    disabilityStatus: null,
    sexualOrientation: null,
    transgender: null,
  },
  defaultResumeId: "doc-1",
  defaultCoverLetterId: null,
};
const noAnswers = () => ({ similar: [] });

describe("Greenhouse job board", () => {
  const snap = load("greenhouse-job-board.html");

  it("labels uploads by their question, not the Attach button", () => {
    expect(keyOf(snap.fields, "Resume/CV")).toBe("resume");
    expect(keyOf(snap.fields, "Cover Letter")).toBe("cover_letter");
  });

  it("recognizes identity, authorization and EEO questions", () => {
    expect(keyOf(snap.fields, "First Name")).toBe("first_name");
    expect(keyOf(snap.fields, "Are you authorized to work in the United States")).toBe("work_authorization");
    expect(keyOf(snap.fields, "Will you now or in the future require visa sponsorship")).toBe("sponsorship");
    expect(keyOf(snap.fields, "I identify my gender as")).toBe("eeo_gender");
    expect(keyOf(snap.fields, "I identify as transgender")).toBe("eeo_transgender");
  });

  it("never answers the pay-range question with a salary figure", () => {
    expect(keyOf(snap.fields, "The national pay range for this role")).toBeNull();
    const plan = planAutofill(snap as never, ctx, noAnswers);
    const payRange = snap.fields.find((f) => f.label.startsWith("The national pay range"));
    expect(plan.fills.some((f) => f.fieldId === payRange?.id)).toBe(false);
  });

  it("types into optionless dropdowns and declines EEO questions", () => {
    const plan = planAutofill(snap as never, ctx, noAnswers);
    const byLabel = (label: string) => plan.fills.find((f) => f.label.startsWith(label))?.value;
    expect(byLabel("Are you authorized to work")).toBe("Yes");
    expect(byLabel("Will you now or in the future require visa sponsorship")).toBe("No");
    expect(byLabel("I identify my gender as")).toBe("Decline");
  });
});

describe("Lever", () => {
  const snap = load("lever-apply.html");

  it("strips the ✱ required marker", () => {
    expect(snap.fields.find((f) => f.name === "name")?.label).toBe("Full name");
  });

  it("finds the question for checkbox and radio groups", () => {
    const pronouns = snap.fields.find((f) => f.name === "pronouns");
    expect(pronouns?.type).toBe("checkbox_group");
    expect(classifyField(pronouns as FormField)?.key).toBe("pronouns");
    expect(keyOf(snap.fields, "Are you eligible to work in the United States")).toBe("work_authorization");
    expect(snap.fields.find((f) => f.name === "eeo[race]")?.label).toBe("Race");
    expect(keyOf(snap.fields, "What gender do you identify as")).toBe("eeo_gender");
  });

  it("answers a Yes/No custom card from work authorization", () => {
    const plan = planAutofill(snap as never, ctx, noAnswers);
    const card = plan.fills.find((f) => f.label.startsWith("Are you eligible"));
    expect(card?.value).toEqual(["Yes"]);
  });
});

describe("Ashby", () => {
  const snap = load("ashby-application.html");

  it("skips the 'autofill from resume' upload and uses the real resume field", () => {
    const plan = planAutofill(snap as never, ctx, noAnswers);
    const uploads = plan.fills.filter((f) => f.documentId);
    expect(uploads.map((f) => f.label)).toEqual(["Resume"]);
  });

  it("treats Yes/No buttons as a radio question", () => {
    const sponsorship = snap.fields.find((f) => f.label.startsWith("Will you now or in the future require"));
    expect(sponsorship).toMatchObject({ type: "radio", options: [{ value: "yes" }, { value: "no" }] });
  });

  it("groups checkboxes named after their options under the survey question", () => {
    const race = snap.fields.find((f) => f.label.startsWith("Which ethnicity"));
    expect(race?.type).toBe("checkbox_group");
    expect(race?.options.map((o) => o.label)).toContain("Hispanic or Latine");
    expect(classifyField(race as FormField)?.key).toBe("eeo_race");
  });

  it("clicks the matching Yes/No button when filling", async () => {
    document.documentElement.innerHTML = readFileSync(
      resolve(__dirname, "../../../../fixtures/forms/ashby-application.html"),
      "utf8",
    ).replace(/^<!doctype html>/i, "");
    const handler = createFrameHandler(document);
    const fresh = (await handler.handle({ op: "snapshot" })) as ReturnType<typeof buildSnapshot>;
    const field = fresh.fields.find((f) => f.label.startsWith("Will you now or in the future require"));
    const no = document.querySelector<HTMLButtonElement>("button[data-option='no']");
    let clicked = false;
    no?.addEventListener("click", () => {
      clicked = true;
    });
    const [result] = (await handler.handle({ op: "fill", fills: [{ fieldId: field?.id ?? "", value: "no" }] })) as {
      ok: boolean;
    }[];
    expect(result?.ok).toBe(true);
    expect(clicked).toBe(true);
    // Yes/No buttons belong to the field, so they aren't offered as page buttons to click.
    expect(fresh.buttons.map((b) => b.label)).not.toContain("No");
  });
});
