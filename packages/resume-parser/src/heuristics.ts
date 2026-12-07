import { emptyParsedResume, type ParsedResume } from "./schema.ts";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,4}/;
const LINKEDIN = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i;
const GITHUB = /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+\/?/i;

const withScheme = (url: string) => (url.startsWith("http") ? url : `https://${url}`).replace(/\/$/, "");

/**
 * Regex extraction of contact details. Always run, so something useful lands even without an LLM, and used to
 * fill contact fields an LLM missed.
 */
export function heuristicParse(text: string): ParsedResume {
  const result = emptyParsedResume();
  result.email = text.match(EMAIL)?.[0] ?? null;
  const linkedin = text.match(LINKEDIN)?.[0];
  const github = text.match(GITHUB)?.[0];
  result.linkedin = linkedin ? withScheme(linkedin) : null;
  result.github = github ? withScheme(github) : null;

  const phone = text.match(PHONE)?.[0]?.trim();
  result.phone = phone && phone.replace(/\D/g, "").length >= 7 ? phone : null;

  // Resumes almost always open with the person's name on its own line.
  const firstLine =
    text
      .split("\n")
      .find((line) => line.trim().length > 0)
      ?.trim() ?? "";
  const words = firstLine.split(/\s+/);
  if (words.length >= 2 && words.length <= 4 && words.every((w) => /^[\p{Lu}][\p{L}'.-]*$/u.test(w))) {
    result.firstName = words[0] ?? null;
    result.lastName = words.at(-1) ?? null;
    if (words.length > 2) result.middleName = words.slice(1, -1).join(" ");
  }
  return result;
}
