export { type CanonicalKey, type Classification, classifyField } from "./classify.ts";
export { canonicalCountry, countryVariants, norm } from "./normalize.ts";
export { matchBoolean, matchDecline, matchOption } from "./options.ts";
export {
  type AnswerLookup,
  type AutofillPlan,
  type Fill,
  type FindAnswer,
  planAutofill,
  toFieldValue,
  type Unresolved,
} from "./plan.ts";
export { type FillContext, type RawValue, type Resolution, resolveFromProfile } from "./resolve.ts";
export * from "./types.ts";
