import { z } from "zod";

const stringList = z.array(z.string().trim().min(1)).default([]);

/** What jobs the user wants; drives scanner scoring and queue limits. */
export const preferencesSchema = z.object({
  targetTitles: stringList,
  keywords: stringList,
  excludeKeywords: stringList,
  excludeCompanies: stringList,
  locations: stringList,
  workplaceTypes: z.array(z.enum(["remote", "hybrid", "onsite"])).default([]),
  minSalary: z.number().nonnegative().nullable().default(null),
  salaryCurrency: z.string().length(3).default("USD"),
  seniority: z
    .array(z.enum(["intern", "junior", "mid", "senior", "staff", "principal", "manager", "director"]))
    .default([]),
  dailyApplicationCap: z.number().int().positive().default(25),
});
export type Preferences = z.infer<typeof preferencesSchema>;

/** App behaviour. Submit confirmation is deliberately absent: it is always required (decision D3). */
export const appSettingsSchema = z.object({
  /** Set when the user finishes (or skips) the onboarding wizard. */
  onboardingCompleted: z.boolean().default(false),
  /** Fill forms but never submit; for trying new ATS adapters. */
  dryRun: z.boolean().default(false),
  /**
   * Read LinkedIn job searches in the user's browser. Off by default: automated reading is against LinkedIn's User
   * Agreement and can get the account restricted, so the user must opt in knowingly.
   */
  linkedinScanning: z.boolean().default(false),
  /** Result pages read per LinkedIn search per scan (25 jobs each). */
  linkedinMaxPages: z.number().int().min(1).max(5).default(2),
  /** Delay between browser actions, to look and behave like a person. */
  actionDelayMs: z.object({ min: z.number().int().nonnegative(), max: z.number().int().nonnegative() }).default({
    min: 150,
    max: 600,
  }),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

/** Voluntary self-identification; only used on forms when `optIn` is true. */
export const eeoSchema = z.object({
  optIn: z.boolean().default(false),
  gender: z.string().trim().nullable().default(null),
  raceEthnicity: z.array(z.string().trim().min(1)).default([]),
  veteranStatus: z.string().trim().nullable().default(null),
  disabilityStatus: z.string().trim().nullable().default(null),
  sexualOrientation: z.string().trim().nullable().default(null),
  transgender: z.string().trim().nullable().default(null),
});
export type Eeo = z.infer<typeof eeoSchema>;
