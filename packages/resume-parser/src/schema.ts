import { z } from "zod";

/*
 * What the LLM returns. Every key is required and nullable (no defaults or optionals) so the schema works with
 * strict structured-output modes across providers. `toImport` converts it into core inputs.
 */

const str = z.string().nullable();
const date = z.string().nullable().describe("YYYY, YYYY-MM or YYYY-MM-DD; null if unknown");

export const parsedResumeSchema = z.object({
  firstName: str,
  middleName: str,
  lastName: str,
  email: str,
  phone: str,
  city: str,
  region: str.describe("State or province"),
  country: str,
  linkedin: str,
  github: str,
  website: str,
  headline: str.describe("Short professional headline, e.g. 'Senior Backend Engineer'"),
  summary: str,
  experience: z.array(
    z.object({
      company: z.string(),
      title: z.string(),
      location: str,
      startDate: date,
      endDate: date,
      isCurrent: z.boolean(),
      description: str,
      highlights: z.array(z.string()).describe("Bullet points, verbatim"),
    }),
  ),
  education: z.array(
    z.object({
      school: z.string(),
      degree: str,
      fieldOfStudy: str,
      startDate: date,
      endDate: date,
      gpa: str,
    }),
  ),
  skills: z.array(z.object({ name: z.string(), category: str })),
  projects: z.array(z.object({ name: z.string(), url: str, description: str, highlights: z.array(z.string()) })),
  certifications: z.array(z.object({ name: z.string(), issuer: str, issueDate: date })),
  languages: z.array(
    z.object({
      name: z.string(),
      proficiency: z
        .enum(["elementary", "limited_working", "professional_working", "full_professional", "native"])
        .nullable(),
    }),
  ),
});
export type ParsedResume = z.infer<typeof parsedResumeSchema>;

export const emptyParsedResume = (): ParsedResume => ({
  firstName: null,
  middleName: null,
  lastName: null,
  email: null,
  phone: null,
  city: null,
  region: null,
  country: null,
  linkedin: null,
  github: null,
  website: null,
  headline: null,
  summary: null,
  experience: [],
  education: [],
  skills: [],
  projects: [],
  certifications: [],
  languages: [],
});
