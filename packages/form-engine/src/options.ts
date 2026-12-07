import { canonicalCountry, norm } from "./normalize.ts";
import type { FieldOption } from "./types.ts";

const YES = /^(yes|y|true|i am|i do|i will|i have|i can|authori[sz]ed|willing|open to)\b/;
const NO = /^(no|n|false|i am not|i m not|i do not|i don t|i will not|i won t|i have not|not )\b/;
const DECLINE =
  /decline|prefer not|rather not|don t wish|do not wish|not wish to|choose not|not to (say|disclose|answer|identify|self identify)|i don t want to answer/;

/** Picks the yes/no option that expresses `value`. Ignores placeholders like "Select…". */
export function matchBoolean(value: boolean, options: FieldOption[]): FieldOption | null {
  const labelled = options.map((o) => ({ o, n: norm(o.label || o.value) }));
  const exact = labelled.find(({ n }) => n === (value ? "yes" : "no"));
  if (exact) return exact.o;
  // Check NO first: "No, I am not authorized" also contains "authorized".
  const match = labelled.find(({ n }) => (value ? YES.test(n) && !NO.test(n) : NO.test(n)));
  return match?.o ?? null;
}

/** The option meaning "I don't want to answer", used for EEO questions when the user hasn't opted in. */
export function matchDecline(options: FieldOption[]): FieldOption | null {
  return options.find((o) => DECLINE.test(norm(o.label))) ?? null;
}

/**
 * Picks the option matching a stored text value: exact label/value, then country aliases, then containment.
 * Returns null when nothing matches clearly — the caller should ask rather than guess.
 */
export function matchOption(value: string, options: FieldOption[]): FieldOption | null {
  const target = norm(value);
  if (!target) return null;
  const candidates = options.filter((o) => norm(o.label) || norm(o.value));

  const exact = candidates.find((o) => norm(o.label) === target || norm(o.value) === target);
  if (exact) return exact;

  const country = canonicalCountry(value);
  const byCountry = candidates.find(
    (o) => canonicalCountry(o.label) === country || canonicalCountry(o.value) === country,
  );
  if (byCountry) return byCountry;

  // Containment either way, preferring the closest length so "Engineering" beats "Engineering Management".
  const contained = candidates
    .map((o) => ({ o, n: norm(o.label) }))
    .filter(({ n }) => n.length > 1 && (n.includes(target) || target.includes(n)))
    .sort((a, b) => Math.abs(a.n.length - target.length) - Math.abs(b.n.length - target.length));
  if (contained.length === 1 || (contained.length > 1 && contained[0]?.n.length !== contained[1]?.n.length)) {
    return contained[0]?.o ?? null;
  }
  return null;
}
