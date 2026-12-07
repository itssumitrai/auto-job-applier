import { z } from "zod";
import { nullableString, partialDateSchema } from "./common.ts";

const dateRange = {
  startDate: partialDateSchema.nullable().default(null),
  endDate: partialDateSchema.nullable().default(null),
};

export const experienceSchema = z.object({
  company: z.string().trim().min(1),
  title: z.string().trim().min(1),
  location: nullableString,
  employmentType: z.enum(["full_time", "part_time", "contract", "internship", "freelance"]).nullable().default(null),
  ...dateRange,
  isCurrent: z.boolean().default(false),
  description: nullableString,
  highlights: z.array(z.string().trim().min(1)).default([]),
});

export const educationSchema = z.object({
  school: z.string().trim().min(1),
  degree: nullableString,
  fieldOfStudy: nullableString,
  ...dateRange,
  gpa: nullableString,
  description: nullableString,
});

export const skillSchema = z.object({
  name: z.string().trim().min(1),
  category: nullableString,
  years: z.number().nonnegative().nullable().default(null),
  level: z.enum(["beginner", "intermediate", "advanced", "expert"]).nullable().default(null),
});

export const projectSchema = z.object({
  name: z.string().trim().min(1),
  url: nullableString,
  ...dateRange,
  description: nullableString,
  highlights: z.array(z.string().trim().min(1)).default([]),
});

export const certificationSchema = z.object({
  name: z.string().trim().min(1),
  issuer: nullableString,
  issueDate: partialDateSchema.nullable().default(null),
  expiryDate: partialDateSchema.nullable().default(null),
  credentialId: nullableString,
  url: nullableString,
});

export const languageSchema = z.object({
  name: z.string().trim().min(1),
  proficiency: z.enum(["elementary", "limited_working", "professional_working", "full_professional", "native"]),
});

/** List-shaped profile sections, stored as typed JSON rows in `profile_items`. */
export const itemSchemas = {
  experience: experienceSchema,
  education: educationSchema,
  skill: skillSchema,
  project: projectSchema,
  certification: certificationSchema,
  language: languageSchema,
} as const;

export type ItemKind = keyof typeof itemSchemas;
export const itemKinds = Object.keys(itemSchemas) as ItemKind[];
export const itemKindSchema = z.enum(itemKinds as [ItemKind, ...ItemKind[]]);
export type ItemData<K extends ItemKind> = z.infer<(typeof itemSchemas)[K]>;

export type Experience = ItemData<"experience">;
export type Education = ItemData<"education">;
export type Skill = ItemData<"skill">;
export type Project = ItemData<"project">;
export type Certification = ItemData<"certification">;
export type Language = ItemData<"language">;
