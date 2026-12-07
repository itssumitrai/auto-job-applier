import { emptyProfile, type Profile } from "@aja/core/schemas";
import { describe, expect, it } from "vitest";
import { matchBoolean, matchDecline, matchOption } from "./options.ts";
import { type AnswerLookup, planAutofill, toFieldValue } from "./plan.ts";
import type { FillContext } from "./resolve.ts";
import { formFieldSchema, formSnapshotSchema } from "./types.ts";

const opts = (...labels: string[]) => labels.map((label, i) => ({ value: String(i), label }));

describe("option matching", () => {
  it("maps booleans onto yes/no wording", () => {
    expect(matchBoolean(true, opts("Select...", "Yes", "No"))?.label).toBe("Yes");
    expect(matchBoolean(false, opts("Yes, I am authorized", "No, I am not authorized"))?.label).toBe(
      "No, I am not authorized",
    );
    expect(matchBoolean(true, opts("Yes, I am authorized", "No, I am not authorized"))?.label).toBe(
      "Yes, I am authorized",
    );
    expect(matchBoolean(true, opts("Red", "Blue"))).toBeNull();
  });

  it("finds decline options", () => {
    expect(matchDecline(opts("Male", "Female", "I don't wish to answer"))?.label).toBe("I don't wish to answer");
    expect(matchDecline(opts("Male", "Decline To Self Identify"))?.label).toBe("Decline To Self Identify");
  });

  it("matches text values exactly, by country alias, then by closest containment", () => {
    expect(matchOption("Bachelor's Degree", opts("Master's Degree", "Bachelor's Degree"))?.label).toBe(
      "Bachelor's Degree",
    );
    expect(matchOption("USA", opts("Canada", "United States"))?.label).toBe("United States");
    expect(matchOption("Engineering", opts("Engineering", "Engineering Management"))?.label).toBe("Engineering");
    expect(matchOption("Computer Science", opts("Computer Science & Engineering", "Biology"))?.label).toBe(
      "Computer Science & Engineering",
    );
    expect(matchOption("Woman", opts("Male", "Female"))).toBeNull();
  });
});

const profile: Profile = {
  ...emptyProfile(),
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: "+1 555 0100",
  links: { linkedin: "https://linkedin.com/in/ada", github: null, website: null, portfolio: null, other: [] },
  address: { line1: null, line2: null, city: "Austin", region: "TX", postalCode: null, country: "USA" },
  workAuthorization: [{ country: "United States", authorized: true, requiresSponsorship: false, status: "Citizen" }],
};

const ctx: FillContext = {
  profile,
  experience: [
    {
      company: "Engines",
      title: "Engineer",
      location: null,
      employmentType: null,
      startDate: "2020",
      endDate: null,
      isCurrent: true,
      description: null,
      highlights: [],
    },
  ],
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
  company: "Acme",
};

/** Roughly what the extension reports for a Greenhouse application page. */
const snapshot = formSnapshotSchema.parse({
  url: "https://boards.greenhouse.io/acme/jobs/1",
  title: "Apply",
  ats: "greenhouse",
  fields: [
    { id: "1", label: "First Name", name: "job_application[first_name]", type: "text", required: true },
    { id: "2", label: "Last Name", type: "text", required: true },
    { id: "3", label: "Email", type: "email", required: true },
    { id: "4", label: "Phone", type: "tel", currentValue: "+1 555 9999" },
    { id: "5", label: "Resume/CV", type: "file", required: true },
    { id: "6", label: "Cover Letter", type: "file" },
    { id: "7", label: "LinkedIn Profile", type: "text" },
    {
      id: "8",
      label: "Are you legally authorized to work in the United States?",
      type: "select",
      required: true,
      options: opts("Select...", "Yes", "No"),
    },
    {
      id: "9",
      label: "Will you now or in the future require sponsorship for employment visa status?",
      type: "radio",
      options: opts("Yes", "No"),
    },
    { id: "10", label: "How did you hear about us?", type: "text" },
    { id: "11", label: "Why do you want to work at Acme?", type: "textarea", required: true },
    {
      id: "12",
      label: "Gender",
      type: "select",
      section: "Voluntary Self-Identification",
      options: opts("Male", "Female", "Decline To Self Identify"),
    },
    { id: "13", label: "Website", type: "text" },
  ],
});

describe("optionless comboboxes", () => {
  it("types the wanted text, since options appear only when the dropdown opens", () => {
    const combo = formFieldSchema.parse({ id: "c", label: "Gender", type: "combobox" });
    expect(toFieldValue({ kind: "decline" }, combo)).toEqual({ value: "Decline" });
    expect(toFieldValue({ kind: "boolean", value: true }, combo)).toEqual({ value: "Yes" });
    expect(toFieldValue({ kind: "text", value: "Austin" }, combo)).toEqual({ value: "Austin" });
  });
});

describe("planAutofill", () => {
  const answers: Record<string, AnswerLookup> = {
    "How did you hear about us?": { exact: { id: "a1", answer: "LinkedIn" }, similar: [] },
    "Why do you want to work at Acme?": {
      similar: [{ id: "a2", question: "Why do you want to work here?", answer: "Generic", score: 0.6 }],
    },
  };
  const plan = planAutofill(snapshot, ctx, (q) => answers[q] ?? { similar: [] });
  const fill = (id: string) => plan.fills.find((f) => f.fieldId === id);
  const unresolved = (id: string) => plan.unresolved.find((u) => u.fieldId === id);

  it("fills recognized profile fields", () => {
    expect(fill("1")).toMatchObject({ value: "Ada", source: "profile", key: "first_name" });
    expect(fill("3")?.value).toBe("ada@example.com");
    expect(fill("7")?.value).toBe("https://linkedin.com/in/ada");
  });

  it("keeps values the site already filled", () => {
    expect(plan.kept).toEqual([{ fieldId: "4", label: "Phone" }]);
  });

  it("attaches the default resume and reports a missing cover letter", () => {
    expect(fill("5")).toMatchObject({ documentId: "doc-1", source: "document" });
    expect(unresolved("6")?.reason).toBe("No cover letter uploaded");
  });

  it("maps work authorization and sponsorship onto the page's options", () => {
    expect(fill("8")?.value).toBe("1"); // "Yes"
    expect(fill("9")?.value).toBe("1"); // "No"
  });

  it("uses exact saved answers and leaves similar ones to the LLM", () => {
    expect(fill("10")).toMatchObject({ value: "LinkedIn", source: "answer", answerId: "a1" });
    expect(unresolved("11")).toMatchObject({
      required: true,
      reason: "No saved answer",
      suggestions: [{ answerId: "a2", score: 0.6 }],
    });
  });

  it("declines EEO questions when the user hasn't opted in", () => {
    expect(fill("12")).toMatchObject({ value: "2", source: "eeo" });
  });

  it("explains missing profile data", () => {
    expect(unresolved("13")?.reason).toBe("No website in profile");
  });
});
