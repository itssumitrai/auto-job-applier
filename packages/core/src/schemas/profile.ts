import { z } from "zod";
import { nullableString, partialDateSchema, patchSchemaOf } from "./common.ts";

export const workAuthorizationSchema = z.object({
  /** Country name or ISO 3166 code, as the user entered it. */
  country: z.string().trim().min(1),
  authorized: z.boolean(),
  requiresSponsorship: z.boolean(),
  /** Free text such as "US Citizen", "Green card", "H-1B". */
  status: nullableString,
});

export const salaryExpectationSchema = z.object({
  min: z.number().nonnegative().nullable().default(null),
  max: z.number().nonnegative().nullable().default(null),
  currency: z.string().length(3).default("USD"),
  period: z.enum(["year", "month", "hour"]).default("year"),
});

export const profileLinksSchema = z.object({
  linkedin: nullableString,
  github: nullableString,
  website: nullableString,
  portfolio: nullableString,
  other: z.array(z.object({ label: z.string().trim().min(1), url: z.string().trim().min(1) })).default([]),
});

export const addressSchema = z.object({
  line1: nullableString,
  line2: nullableString,
  city: nullableString,
  region: nullableString,
  postalCode: nullableString,
  country: nullableString,
});

/** The singleton profile: facts about the user that are not lists. */
export const profileSchema = z.object({
  firstName: nullableString,
  middleName: nullableString,
  lastName: nullableString,
  preferredName: nullableString,
  pronouns: nullableString,
  email: z.email().nullable().default(null),
  phone: nullableString,
  address: addressSchema.default(addressSchema.parse({})),
  links: profileLinksSchema.default(profileLinksSchema.parse({})),
  headline: nullableString,
  summary: nullableString,
  workAuthorization: z.array(workAuthorizationSchema).default([]),
  noticePeriod: nullableString,
  earliestStartDate: partialDateSchema.nullable().default(null),
  salaryExpectation: salaryExpectationSchema.nullable().default(null),
  willingToRelocate: z.boolean().nullable().default(null),
});
export type Profile = z.infer<typeof profileSchema>;
export type ProfileField = keyof Profile;

/** Top-level fields are replaced wholesale; nested objects are not deep-merged. */
export const profilePatchSchema = patchSchemaOf(profileSchema);
export type ProfilePatch = Partial<Profile>;

export const emptyProfile = (): Profile => profileSchema.parse({});
