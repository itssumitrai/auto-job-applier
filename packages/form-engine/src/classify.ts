import { canonicalCountry, norm } from "./normalize.ts";
import type { FieldType, FormField } from "./types.ts";

/** Semantic meaning of a form field, independent of how a particular site labels it. */
export type CanonicalKey =
  | "first_name"
  | "last_name"
  | "middle_name"
  | "full_name"
  | "preferred_name"
  | "pronouns"
  | "email"
  | "phone"
  | "address_line1"
  | "address_line2"
  | "city"
  | "region"
  | "postal_code"
  | "country"
  | "location"
  | "linkedin_url"
  | "github_url"
  | "portfolio_url"
  | "website_url"
  | "current_company"
  | "current_title"
  | "school"
  | "degree"
  | "field_of_study"
  | "salary_expectation"
  | "notice_period"
  | "start_date"
  | "willing_to_relocate"
  | "work_authorization"
  | "sponsorship"
  | "resume"
  | "cover_letter"
  | "eeo_gender"
  | "eeo_race"
  | "eeo_hispanic"
  | "eeo_veteran"
  | "eeo_disability"
  | "eeo_sexual_orientation"
  | "eeo_transgender";

export interface Classification {
  key: CanonicalKey;
  /** 0..1; autocomplete/name matches are more reliable than label wording. */
  confidence: number;
  /** For work authorization / sponsorship questions that name a country. */
  country?: string;
  matchedBy: "autocomplete" | "name" | "label";
}

interface Rule {
  key: CanonicalKey;
  autocomplete?: string[];
  name?: RegExp;
  label?: RegExp;
  /** Restrict to these field types (e.g. uploads only match file inputs). */
  types?: FieldType[];
  /** Labels that look similar but mean something else. */
  not?: RegExp;
}

const FILE: FieldType[] = ["file"];
const NOT_FILE: FieldType[] = [
  "text",
  "email",
  "tel",
  "url",
  "number",
  "date",
  "textarea",
  "select",
  "combobox",
  "radio",
  "checkbox",
  "checkbox_group",
  "unknown",
];

/** Ordered: the first matching rule wins, so specific rules come before general ones. */
const RULES: Rule[] = [
  // "Autofill from resume" uploads make the site overwrite answers from its own parse; leave those alone.
  {
    key: "resume",
    types: FILE,
    name: /resume|cv\b/,
    label: /\b(resume|cv|curriculum vitae)\b/,
    not: /autofill|auto fill|parse/,
  },
  { key: "cover_letter", types: FILE, name: /cover/, label: /cover letter/ },

  { key: "preferred_name", label: /\b(preferred|nick) ?(first )?name\b/, name: /preferred_?name/ },
  {
    key: "first_name",
    autocomplete: ["given-name"],
    name: /(^|[^a-z])(first_?name|fname|given_?name)/,
    label: /^(legal )?first name|^given name|^forename/,
  },
  {
    key: "last_name",
    autocomplete: ["family-name"],
    name: /(last_?name|lname|family_?name|surname)/,
    label: /^(legal )?(last name|family name|surname)/,
  },
  { key: "middle_name", autocomplete: ["additional-name"], name: /middle_?name/, label: /^middle name/ },
  {
    key: "full_name",
    autocomplete: ["name"],
    name: /^(full_?)?name$/,
    label: /^(full |legal )?name$/,
    not: /company|school|employer|reference|referr/,
  },
  { key: "pronouns", label: /pronoun/ },
  {
    key: "email",
    autocomplete: ["email"],
    name: /e_?mail/,
    label: /\be ?mail\b/,
    types: NOT_FILE,
    not: /confirm|re enter|verify/,
  },
  {
    key: "phone",
    autocomplete: ["tel", "tel-national"],
    name: /phone|mobile|tel\b/,
    label: /\b(phone|mobile|cell|telephone)\b/,
    not: /type|country code|extension/,
  },

  { key: "linkedin_url", name: /linkedin/, label: /linkedin/ },
  { key: "github_url", name: /github/, label: /github/ },
  { key: "portfolio_url", name: /portfolio/, label: /portfolio/ },
  {
    key: "website_url",
    autocomplete: ["url"],
    name: /website|personal_?site|blog/,
    label: /\b(website|personal site|blog|other url)\b/,
  },

  {
    key: "address_line2",
    autocomplete: ["address-line2"],
    name: /address_?(line_?)?2/,
    label: /address (line )?2|apartment|suite/,
  },
  {
    key: "address_line1",
    autocomplete: ["address-line1", "street-address"],
    name: /address_?(line_?)?1|street/,
    label: /^(street )?address( line 1)?$|^street/,
  },
  {
    key: "postal_code",
    autocomplete: ["postal-code"],
    name: /zip|postal/,
    label: /\b(zip|postal|post code|postcode)\b/,
  },
  { key: "city", autocomplete: ["address-level2"], name: /(^|_)city/, label: /^city\b|^town\b/ },
  {
    key: "region",
    autocomplete: ["address-level1"],
    name: /(^|_)(state|province|region)/,
    label: /^(state|province|region|county)\b/,
  },
  {
    key: "country",
    autocomplete: ["country", "country-name"],
    name: /(^|_)country$/,
    label: /^country( of residence)?$/,
  },
  {
    key: "location",
    name: /^location|candidate_?location/,
    label: /^(current )?location\b|where are you (currently )?(located|based)|city and state/,
  },

  {
    key: "current_company",
    autocomplete: ["organization"],
    name: /current_?(company|employer)|^org$/,
    label: /current (company|employer)|^company( name)?$|^employer$/,
  },
  {
    key: "current_title",
    autocomplete: ["organization-title"],
    name: /current_?title|job_?title/,
    label: /current (job )?title|^(job )?title$|current role/,
  },
  { key: "school", name: /school|university|college/, label: /^(school|university|college|institution)( name)?$/ },
  { key: "degree", name: /degree/, label: /^degree\b/ },
  {
    key: "field_of_study",
    name: /discipline|major|field_?of_?study/,
    label: /^(discipline|major|field of study|area of study)$/,
  },

  // Only questions asking for the user's number. "The pay range for this role is X, are you comfortable?" is a yes/no
  // question that a salary figure must never answer.
  {
    key: "salary_expectation",
    name: /salary_?expect|desired_?salary|expected_?salary|compensation_?expect/,
    label:
      /^(expected |desired |target )?(salary|compensation)( expectations?| requirements?)?$|(salary|compensation|pay) (expectation|requirement)|(expected|desired|target) (salary|compensation|pay)/,
    not: /range for this|pay range|comfortable|this range|aligned? with/,
  },
  { key: "notice_period", name: /notice/, label: /notice period|how much notice/ },
  {
    key: "start_date",
    name: /start_?date|available_?date/,
    label: /(earliest|available|desired|possible) start|when can you start|start date|availability date/,
  },
  { key: "willing_to_relocate", label: /relocat/ },
  // Sponsorship before authorization: "authorized ... without sponsorship" is still an authorization question, but
  // "require sponsorship" is the sponsorship one.
  {
    key: "sponsorship",
    label: /(require|need|requires)\b.*\bsponsor|sponsorship (now|in the future)|visa sponsorship/,
  },
  {
    key: "work_authorization",
    label: /(legally )?(authori[sz]ed|eligible|permitted|right) to work|work authori[sz]ation|work permit/,
  },

  { key: "eeo_sexual_orientation", label: /sexual orientation/ },
  { key: "eeo_transgender", label: /transgender/ },
  { key: "eeo_hispanic", label: /hispanic|latino/ },
  { key: "eeo_race", label: /\b(race|ethnicity|ethnic)\b/ },
  {
    key: "eeo_gender",
    label: /^(gender|sex)\b|gender identity|what is your gender|identify my gender|gender do you identify/,
  },
  { key: "eeo_veteran", label: /veteran/ },
  { key: "eeo_disability", label: /disabilit/ },
];

const COUNTRY_PATTERNS: [RegExp, string][] = [
  [/\b(us|u s|usa|u s a|united states|america)\b/, "united states"],
  [/\b(uk|u k|united kingdom|great britain|britain)\b/, "united kingdom"],
  [/\bcanada\b/, "canada"],
  [/\b(eu|european union)\b/, "european union"],
  [/\bgermany\b/, "germany"],
  [/\bindia\b/, "india"],
  [/\baustralia\b/, "australia"],
  [/\bnetherlands\b/, "netherlands"],
];

function mentionedCountry(text: string): string | undefined {
  for (const [pattern, country] of COUNTRY_PATTERNS) if (pattern.test(text)) return canonicalCountry(country);
  return undefined;
}

function applies(rule: Rule, type: FieldType): boolean {
  return !rule.types || rule.types.includes(type);
}

/**
 * Maps a field to what it asks for. Returns null when unsure; unresolved fields go to the answer bank and then the
 * LLM, which is safer than a wrong guess.
 */
export function classifyField(field: FormField): Classification | null {
  const label = norm(field.label || field.placeholder);
  const name = (field.name ?? "").toLowerCase();
  const autocomplete = (field.autocomplete ?? "").toLowerCase().split(/\s+/).at(-1) ?? "";

  if (autocomplete && autocomplete !== "off" && autocomplete !== "on") {
    const rule = RULES.find((r) => applies(r, field.type) && r.autocomplete?.includes(autocomplete));
    if (rule) return { key: rule.key, confidence: 0.95, matchedBy: "autocomplete" };
  }

  for (const rule of RULES) {
    if (!applies(rule, field.type)) continue;
    if (rule.not?.test(label)) continue;
    if (rule.label?.test(label)) {
      const result: Classification = { key: rule.key, confidence: 0.85, matchedBy: "label" };
      if (rule.key === "work_authorization" || rule.key === "sponsorship") {
        const country = mentionedCountry(label);
        if (country) result.country = country;
      }
      return result;
    }
  }

  // Name attributes are reliable on ATS forms (e.g. Greenhouse `job_application[first_name]`) but often absent or
  // auto-generated elsewhere, so they only decide when the label didn't.
  if (name) {
    const rule = RULES.find((r) => applies(r, field.type) && r.name?.test(name) && !r.not?.test(label));
    if (rule) return { key: rule.key, confidence: 0.8, matchedBy: "name" };
  }
  return null;
}
