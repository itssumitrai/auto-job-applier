/**
 * Normalizes a form question so trivially different phrasings share one key:
 * "Are you legally authorized to work in the US? *" → "are you legally authorized to work in the us".
 */
export function normalizeQuestion(question: string): string {
  return question
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\((required|optional)\)/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Normalizes a company name for matching: "Acme, Inc." → "acme". */
export function normalizeCompany(company: string): string {
  return normalizeQuestion(company)
    .replace(/\b(inc|llc|ltd|limited|corp|corporation|co|gmbh|plc|sa|ag|bv)\b/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const STOPWORDS = new Set(
  "a an the and or of to in on for with at by from is are was were be been do does did you your yours i me my we our this that it as if please".split(
    " ",
  ),
);

/** Content words of a question, for similarity scoring. */
export function questionTokens(question: string): Set<string> {
  return new Set(
    normalizeQuestion(question)
      .split(" ")
      .filter((t) => t.length > 1 && !STOPWORDS.has(t)),
  );
}

/** Dice similarity of two questions' content words, 0..1 (kinder than Jaccard to short questions). */
export function questionSimilarity(a: string, b: string): number {
  const ta = questionTokens(a);
  const tb = questionTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return (2 * shared) / (ta.size + tb.size);
}

/**
 * Identifies "the same job" across URLs (a board link and a LinkedIn link to one posting). Null without company and
 * title, which is too little to call two jobs the same.
 */
export function jobDedupeHash(company: string | null, title: string | null, location: string | null): string | null {
  if (!company?.trim() || !title?.trim()) return null;
  return [normalizeCompany(company), normalizeQuestion(title), normalizeQuestion(location ?? "")].join("|");
}
