import { describe, expect, it } from "vitest";
import { type CanonicalKey, classifyField } from "./classify.ts";
import { type FieldType, type FormField, formFieldSchema } from "./types.ts";

const field = (label: string, extra: Partial<FormField> & { type?: FieldType } = {}) =>
  formFieldSchema.parse({ id: "f", label, type: "text", ...extra });

/** Labels as they appear on real Greenhouse, Lever, Ashby, Workday and SmartRecruiters forms. */
const corpus: [string, CanonicalKey | null, Partial<FormField>?][] = [
  ["First Name", "first_name"],
  ["Legal First Name *", "first_name"],
  ["Preferred First Name", "preferred_name"],
  ["Last Name", "last_name"],
  ["Family name", "last_name"],
  ["Full name", "full_name"],
  ["Name", "full_name"],
  ["Company name", "current_company"],
  ["Email", "email"],
  ["Email address", "email"],
  ["Confirm email", null],
  ["Phone", "phone"],
  ["Mobile phone number", "phone"],
  ["Phone device type", null],
  ["LinkedIn Profile", "linkedin_url"],
  ["LinkedIn URL", "linkedin_url"],
  ["GitHub URL", "github_url"],
  ["Portfolio", "portfolio_url"],
  ["Website", "website_url"],
  ["Address Line 1", "address_line1"],
  ["City", "city"],
  ["State/Province", "region"],
  ["Postal Code", "postal_code"],
  ["Location (City)", "location"],
  ["Where are you currently located?", "location"],
  ["Current Company", "current_company"],
  ["Current title", "current_title"],
  ["School", "school"],
  ["Degree", "degree"],
  ["Discipline", "field_of_study"],
  ["What are your salary expectations?", "salary_expectation"],
  ["Desired compensation", "salary_expectation"],
  ["Salary", "salary_expectation"],
  [
    "The national pay range for this role is $116,900.00 - $137,500.00 base. Are you comfortable with this range?",
    null,
  ],
  ["I identify my gender as:", "eeo_gender"],
  ["I identify as transgender:", "eeo_transgender"],
  ["I identify my sexual orientation as:", "eeo_sexual_orientation"],
  ["What is your notice period?", "notice_period"],
  ["When can you start?", "start_date"],
  ["Are you willing to relocate?", "willing_to_relocate"],
  ["Are you legally authorized to work in the United States?", "work_authorization"],
  ["Are you eligible to work in the UK?", "work_authorization"],
  [
    "Will you now or in the future require sponsorship for employment visa status (e.g. H-1B visa status)?",
    "sponsorship",
  ],
  ["Do you require visa sponsorship?", "sponsorship"],
  ["Gender", "eeo_gender"],
  ["Are you Hispanic/Latino?", "eeo_hispanic"],
  ["Race", "eeo_race"],
  ["Veteran Status", "eeo_veteran"],
  ["Disability Status", "eeo_disability"],
  ["How did you hear about us?", null],
  ["Why do you want to work at Acme?", null],
];

describe("classifyField label corpus", () => {
  it.each(corpus)("%s → %s", (label, expected, extra) => {
    expect(classifyField(field(label, extra))?.key ?? null).toBe(expected);
  });
});

describe("classifyField signals", () => {
  it("prefers autocomplete tokens", () => {
    expect(classifyField(field("Your details", { autocomplete: "shipping given-name" }))).toMatchObject({
      key: "first_name",
      matchedBy: "autocomplete",
    });
  });

  it("falls back to the name attribute when the label is unhelpful", () => {
    expect(classifyField(field("", { name: "job_application[last_name]" }))?.key).toBe("last_name");
  });

  it("matches uploads only on file inputs", () => {
    expect(classifyField(field("Resume/CV", { type: "file" }))?.key).toBe("resume");
    expect(classifyField(field("Cover Letter", { type: "file" }))?.key).toBe("cover_letter");
    expect(classifyField(field("Resume/CV", { type: "textarea" }))).toBeNull();
    expect(classifyField(field("Autofill from resume", { type: "file" }))).toBeNull();
  });

  it("extracts the country from authorization questions", () => {
    expect(classifyField(field("Are you legally authorized to work in the U.S.?"))).toMatchObject({
      key: "work_authorization",
      country: "united states",
    });
    expect(classifyField(field("Do you require sponsorship to work in Canada?"))).toMatchObject({
      key: "sponsorship",
      country: "canada",
    });
  });
});
