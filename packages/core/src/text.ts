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
