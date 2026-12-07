import type { FieldDef } from "../components/field-form.tsx";
import type { ItemKind } from "./types.ts";

const opts = (values: string[]) => values.map((v) => ({ value: v, label: v.replace(/_/g, " ") }));

/** Form layout and one-line summary for each list-shaped profile section. */
export const itemSections: Record<
  ItemKind,
  { title: string; singular: string; fields: FieldDef[]; summary: (d: Record<string, unknown>) => [string, string?] }
> = {
  experience: {
    title: "Experience",
    singular: "role",
    fields: [
      { name: "title", label: "Title", type: "text", required: true },
      { name: "company", label: "Company", type: "text", required: true },
      { name: "location", label: "Location", type: "text" },
      {
        name: "employmentType",
        label: "Employment type",
        type: "select",
        options: opts(["full_time", "part_time", "contract", "internship", "freelance"]),
      },
      { name: "startDate", label: "Start", type: "date" },
      { name: "endDate", label: "End", type: "date" },
      { name: "isCurrent", label: "I currently work here", type: "checkbox" },
      { name: "description", label: "Description", type: "textarea" },
      { name: "highlights", label: "Highlights", type: "lines" },
    ],
    summary: (d) => [`${d.title} · ${d.company}`, dates(d)],
  },
  education: {
    title: "Education",
    singular: "school",
    fields: [
      { name: "school", label: "School", type: "text", required: true },
      { name: "degree", label: "Degree", type: "text" },
      { name: "fieldOfStudy", label: "Field of study", type: "text" },
      { name: "gpa", label: "GPA", type: "text" },
      { name: "startDate", label: "Start", type: "date" },
      { name: "endDate", label: "End", type: "date" },
      { name: "description", label: "Description", type: "textarea" },
    ],
    summary: (d) => [
      [d.degree, d.fieldOfStudy].filter(Boolean).join(", ") || String(d.school),
      `${d.school} ${dates(d) ?? ""}`,
    ],
  },
  skill: {
    title: "Skills",
    singular: "skill",
    fields: [
      { name: "name", label: "Skill", type: "text", required: true },
      { name: "category", label: "Category", type: "text" },
      { name: "years", label: "Years", type: "number" },
      {
        name: "level",
        label: "Level",
        type: "select",
        options: opts(["beginner", "intermediate", "advanced", "expert"]),
      },
    ],
    summary: (d) => [
      String(d.name),
      [d.category, d.years ? `${d.years} yrs` : null, d.level].filter(Boolean).join(" · "),
    ],
  },
  project: {
    title: "Projects",
    singular: "project",
    fields: [
      { name: "name", label: "Name", type: "text", required: true },
      { name: "url", label: "URL", type: "url" },
      { name: "startDate", label: "Start", type: "date" },
      { name: "endDate", label: "End", type: "date" },
      { name: "description", label: "Description", type: "textarea" },
      { name: "highlights", label: "Highlights", type: "lines" },
    ],
    summary: (d) => [String(d.name), (d.url as string) ?? undefined],
  },
  certification: {
    title: "Certifications",
    singular: "certification",
    fields: [
      { name: "name", label: "Name", type: "text", required: true },
      { name: "issuer", label: "Issuer", type: "text" },
      { name: "issueDate", label: "Issued", type: "date" },
      { name: "expiryDate", label: "Expires", type: "date" },
      { name: "credentialId", label: "Credential ID", type: "text" },
      { name: "url", label: "URL", type: "url" },
    ],
    summary: (d) => [String(d.name), [d.issuer, d.issueDate].filter(Boolean).join(" · ")],
  },
  language: {
    title: "Languages",
    singular: "language",
    fields: [
      { name: "name", label: "Language", type: "text", required: true },
      {
        name: "proficiency",
        label: "Proficiency",
        type: "select",
        required: true,
        options: opts(["elementary", "limited_working", "professional_working", "full_professional", "native"]),
      },
    ],
    summary: (d) => [String(d.name), String(d.proficiency).replace(/_/g, " ")],
  },
};

function dates(d: Record<string, unknown>): string | undefined {
  if (!d.startDate && !d.endDate && !d.isCurrent) return undefined;
  return `${d.startDate ?? "?"} – ${d.isCurrent ? "present" : (d.endDate ?? "?")}`;
}
