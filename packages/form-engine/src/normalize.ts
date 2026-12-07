/** Lowercase, accent-free, punctuation-free text for matching labels and options. */
export function norm(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\((required|optional)\)/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const COUNTRY_ALIASES: Record<string, string[]> = {
  "united states": ["us", "usa", "u s", "u s a", "united states of america", "america"],
  "united kingdom": ["uk", "u k", "great britain", "britain", "england", "gb"],
  canada: ["ca", "can"],
  germany: ["de", "deutschland"],
  india: ["in", "ind"],
  "united arab emirates": ["uae"],
  netherlands: ["nl", "the netherlands", "holland"],
  australia: ["au", "aus"],
};

/** Canonical country name for common spellings ("USA" → "united states"); otherwise the normalized input. */
export function canonicalCountry(country: string | null | undefined): string {
  const n = norm(country);
  for (const [name, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (n === name || aliases.includes(n)) return name;
  }
  return n;
}

/** Every way a country might be written, for spotting it inside a question. */
export function countryVariants(country: string): string[] {
  const canonical = canonicalCountry(country);
  return [canonical, ...(COUNTRY_ALIASES[canonical] ?? [])];
}
