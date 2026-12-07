import { normalizeCompany, normalizeQuestion, type Preferences } from "@aja/core";

export interface ScoreInput {
  title: string | null;
  company: string | null;
  location: string | null;
  remote: boolean | null;
  description: string | null;
}

export interface ScoreResult {
  /** 0–100. */
  score: number;
  reasons: string[];
  /** Why the job is ruled out entirely (excluded company or keyword), if it is. */
  excluded: string | null;
}

const SENIORITY: [Preferences["seniority"][number], RegExp][] = [
  ["intern", /\b(intern|internship)\b/],
  ["junior", /\b(junior|jr|entry level|graduate|new grad)\b/],
  ["director", /\b(director|vp|vice president|head of)\b/],
  ["manager", /\b(manager|engineering manager|em)\b/],
  ["principal", /\bprincipal\b/],
  ["staff", /\bstaff\b/],
  ["senior", /\b(senior|sr|lead)\b/],
];

const has = (text: string, phrase: string) => {
  const p = normalizeQuestion(phrase);
  return p.length > 0 && ` ${text} `.includes(` ${p} `);
};

/** Whether the user has said what they're looking for; without it, scores are not meaningful. */
export function hasPreferences(prefs: Preferences): boolean {
  return prefs.targetTitles.length > 0 || prefs.keywords.length > 0;
}

/**
 * Rule-based relevance against the user's preferences, with human-readable reasons. Deterministic and cheap, so it
 * runs on every scanned posting; an LLM can refine the ranking later.
 */
export function scoreJob(job: ScoreInput, prefs: Preferences): ScoreResult {
  const title = normalizeQuestion(job.title ?? "");
  const text = `${title} ${normalizeQuestion(job.description ?? "")}`;
  const location = normalizeQuestion(job.location ?? "");
  const reasons: string[] = [];

  if (job.company && prefs.excludeCompanies.some((c) => normalizeCompany(c) === normalizeCompany(job.company ?? ""))) {
    return { score: 0, reasons: ["Excluded company"], excluded: `You excluded ${job.company}` };
  }
  const banned = prefs.excludeKeywords.find((k) => has(text, k));
  if (banned) return { score: 0, reasons: [`Mentions "${banned}"`], excluded: `Mentions excluded keyword "${banned}"` };

  let score = 0;

  if (prefs.targetTitles.length === 0) score += 20;
  else {
    const best = prefs.targetTitles
      .map((t) => {
        const words = normalizeQuestion(t).split(" ").filter(Boolean);
        return { t, share: words.filter((w) => ` ${title} `.includes(` ${w} `)).length / Math.max(words.length, 1) };
      })
      .sort((a, b) => b.share - a.share)[0];
    if (best && best.share === 1) {
      score += 45;
      reasons.push(`Title matches "${best.t}"`);
    } else if (best && best.share >= 0.5) {
      score += 25;
      reasons.push(`Title partly matches "${best.t}"`);
    } else reasons.push("Title doesn't match your target titles");
  }

  const keywords = prefs.keywords.filter((k) => has(text, k));
  if (keywords.length) {
    score += Math.min(30, keywords.length * 6);
    reasons.push(`Mentions ${keywords.slice(0, 5).join(", ")}`);
  }

  const isRemote = job.remote === true || /\b(remote|anywhere)\b/.test(location);
  if (prefs.locations.length === 0 && prefs.workplaceTypes.length === 0) score += 15;
  else if (isRemote && prefs.workplaceTypes.includes("remote")) {
    score += 25;
    reasons.push("Remote");
  } else {
    const place = prefs.locations.find((l) => has(location, l));
    if (place) {
      score += 25;
      reasons.push(`In ${place}`);
    } else if (job.location) reasons.push(`Location "${job.location}" isn't one of yours`);
  }

  const level = SENIORITY.find(([, re]) => re.test(title))?.[0];
  if (prefs.seniority.length && level) {
    if (prefs.seniority.includes(level)) {
      score += 10;
      reasons.push(`${level} level`);
    } else {
      score -= 25;
      reasons.push(`${level} level isn't one you want`);
    }
  }

  return { score: Math.max(0, Math.min(100, score)), reasons, excluded: null };
}
