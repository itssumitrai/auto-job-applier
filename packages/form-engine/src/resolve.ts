import type { Education, Eeo, Experience, Profile } from "@aja/core/schemas";
import type { Classification } from "./classify.ts";
import { canonicalCountry } from "./normalize.ts";
import type { FormField } from "./types.ts";

/** Everything needed to fill a form, read fresh from the database for each autofill. */
export interface FillContext {
  profile: Profile;
  experience: Experience[];
  education: Education[];
  eeo: Eeo;
  defaultResumeId: string | null;
  defaultCoverLetterId: string | null;
  /** Hiring company, for company-scoped answers. */
  company?: string;
  /** Country of the job, for authorization questions that don't name one. */
  jobCountry?: string;
}

/** A raw value before it is mapped onto the field's options. */
export type RawValue =
  | { kind: "text"; value: string }
  | { kind: "boolean"; value: boolean }
  | { kind: "list"; value: string[] }
  | { kind: "decline" }
  | { kind: "file"; documentId: string };

export type Resolution = { ok: true; raw: RawValue } | { ok: false; reason: string };

const text = (value: string | null | undefined, missing: string): Resolution =>
  value?.trim() ? { ok: true, raw: { kind: "text", value: value.trim() } } : { ok: false, reason: missing };

const bool = (value: boolean | null | undefined, missing: string): Resolution =>
  value === null || value === undefined
    ? { ok: false, reason: missing }
    : { ok: true, raw: { kind: "boolean", value } };

function currentJob(ctx: FillContext): Experience | undefined {
  return ctx.experience.find((e) => e.isCurrent) ?? ctx.experience[0];
}

function authorizationFor(cls: Classification, ctx: FillContext) {
  const entries = ctx.profile.workAuthorization;
  const country = cls.country ?? (ctx.jobCountry ? canonicalCountry(ctx.jobCountry) : undefined);
  if (country) return entries.find((e) => canonicalCountry(e.country) === country);
  // No country named and only one on file: that's the one the user can answer for.
  return entries.length === 1 ? entries[0] : undefined;
}

/** Looks up the profile value for a classified field. */
export function resolveFromProfile(cls: Classification, field: FormField, ctx: FillContext): Resolution {
  const p = ctx.profile;
  switch (cls.key) {
    case "first_name":
      return text(p.firstName, "No first name in profile");
    case "last_name":
      return text(p.lastName, "No last name in profile");
    case "middle_name":
      return text(p.middleName, "No middle name in profile");
    case "preferred_name":
      return text(p.preferredName ?? p.firstName, "No preferred name in profile");
    case "full_name":
      return text([p.firstName, p.lastName].filter(Boolean).join(" "), "No name in profile");
    case "pronouns":
      return text(p.pronouns, "No pronouns in profile");
    case "email":
      return text(p.email, "No email in profile");
    case "phone":
      return text(p.phone, "No phone in profile");
    case "address_line1":
      return text(p.address.line1, "No street address in profile");
    case "address_line2":
      return text(p.address.line2, "No address line 2 in profile");
    case "city":
      return text(p.address.city, "No city in profile");
    case "region":
      return text(p.address.region, "No state/region in profile");
    case "postal_code":
      return text(p.address.postalCode, "No postal code in profile");
    case "country":
      return text(p.address.country, "No country in profile");
    case "location":
      return text(
        [p.address.city, p.address.region, p.address.country].filter(Boolean).join(", "),
        "No location in profile",
      );
    case "linkedin_url":
      return text(p.links.linkedin, "No LinkedIn URL in profile");
    case "github_url":
      return text(p.links.github, "No GitHub URL in profile");
    case "portfolio_url":
      return text(p.links.portfolio ?? p.links.website, "No portfolio URL in profile");
    case "website_url":
      return text(p.links.website ?? p.links.portfolio, "No website in profile");
    case "current_company":
      return text(currentJob(ctx)?.company, "No experience in profile");
    case "current_title":
      return text(currentJob(ctx)?.title, "No experience in profile");
    case "school":
      return text(ctx.education[0]?.school, "No education in profile");
    case "degree":
      return text(ctx.education[0]?.degree, "No degree in profile");
    case "field_of_study":
      return text(ctx.education[0]?.fieldOfStudy, "No field of study in profile");
    case "salary_expectation": {
      const s = p.salaryExpectation;
      if (!s || (s.min === null && s.max === null)) return { ok: false, reason: "No salary expectation in profile" };
      if (field.type === "number") return text(String(s.min ?? s.max), "");
      const range = s.min !== null && s.max !== null && s.min !== s.max ? `${s.min}-${s.max}` : String(s.min ?? s.max);
      return text(`${range} ${s.currency}${s.period === "year" ? "" : ` per ${s.period}`}`, "");
    }
    case "notice_period":
      return text(p.noticePeriod, "No notice period in profile");
    case "start_date": {
      const date = p.earliestStartDate;
      if (!date) return { ok: false, reason: "No start date in profile" };
      if (field.type === "date" && date.length !== 10)
        return { ok: false, reason: "Profile start date is not a full date" };
      return text(date, "");
    }
    case "willing_to_relocate":
      return bool(p.willingToRelocate, "Relocation preference not in profile");
    case "work_authorization": {
      const entry = authorizationFor(cls, ctx);
      return entry
        ? { ok: true, raw: { kind: "boolean", value: entry.authorized } }
        : { ok: false, reason: `No work authorization on file for ${cls.country ?? "this country"}` };
    }
    case "sponsorship": {
      const entry = authorizationFor(cls, ctx);
      return entry
        ? { ok: true, raw: { kind: "boolean", value: entry.requiresSponsorship } }
        : { ok: false, reason: `No sponsorship answer on file for ${cls.country ?? "this country"}` };
    }
    case "resume":
      return ctx.defaultResumeId
        ? { ok: true, raw: { kind: "file", documentId: ctx.defaultResumeId } }
        : { ok: false, reason: "No resume uploaded" };
    case "cover_letter":
      return ctx.defaultCoverLetterId
        ? { ok: true, raw: { kind: "file", documentId: ctx.defaultCoverLetterId } }
        : { ok: false, reason: "No cover letter uploaded" };
    case "eeo_gender":
    case "eeo_race":
    case "eeo_hispanic":
    case "eeo_veteran":
    case "eeo_disability":
    case "eeo_sexual_orientation":
    case "eeo_transgender":
      return resolveEeo(cls.key, ctx.eeo);
  }
}

function resolveEeo(key: Classification["key"], eeo: Eeo): Resolution {
  if (!eeo.optIn) return { ok: true, raw: { kind: "decline" } };
  switch (key) {
    case "eeo_gender":
      return text(eeo.gender, "Gender not set in EEO settings");
    case "eeo_veteran":
      return text(eeo.veteranStatus, "Veteran status not set in EEO settings");
    case "eeo_disability":
      return text(eeo.disabilityStatus, "Disability status not set in EEO settings");
    case "eeo_sexual_orientation":
      return text(eeo.sexualOrientation, "Sexual orientation not set in EEO settings");
    case "eeo_transgender":
      return text(eeo.transgender, "Transgender identity not set in EEO settings");
    case "eeo_race":
      return eeo.raceEthnicity.length
        ? { ok: true, raw: { kind: "list", value: eeo.raceEthnicity } }
        : { ok: false, reason: "Race/ethnicity not set in EEO settings" };
    case "eeo_hispanic":
      return eeo.raceEthnicity.length
        ? { ok: true, raw: { kind: "boolean", value: eeo.raceEthnicity.some((r) => /hispanic|latin/i.test(r)) } }
        : { ok: false, reason: "Race/ethnicity not set in EEO settings" };
    default:
      return { ok: false, reason: "Unknown EEO question" };
  }
}
