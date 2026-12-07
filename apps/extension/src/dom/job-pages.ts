import { clean, isVisible } from "./walk.ts";

/** A job listed on a search results page. */
export interface JobCard {
  externalId: string;
  url: string;
  title: string | null;
  company: string | null;
  location: string | null;
  easyApply: boolean;
}

export type ApplyTarget =
  | { kind: "easy_apply"; url: null }
  | { kind: "external"; url: string }
  /** An external Apply button that only reveals its destination when clicked (handled by the background). */
  | { kind: "external_click"; url: null }
  | { kind: "none"; url: null };

const JOB_VIEW = /\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})/;
const ID_ATTRS = ["data-occludable-job-id", "data-job-id"];

const text = (root: Element, selectors: string): string | null => {
  for (const selector of selectors.split(",")) {
    const el = root.querySelector(selector.trim());
    const value = clean(el?.textContent);
    if (value) return value;
  }
  return null;
};

function cardId(el: Element): string | null {
  for (const attr of ID_ATTRS) {
    const value = el.getAttribute(attr);
    if (value && /^\d+$/.test(value)) return value;
  }
  const urn = el.getAttribute("data-entity-urn")?.match(/jobPosting:(\d+)/);
  return urn?.[1] ?? null;
}

/** Visible title text, preferring the aria-hidden copy LinkedIn renders next to a screen-reader duplicate. */
function cardTitle(card: Element): string | null {
  const link = card.querySelector(".job-card-list__title, .job-card-container__link, a[href*='/jobs/view/']");
  return (
    text(card, ".base-search-card__title") ??
    (link && (text(link, "[aria-hidden='true'], strong") ?? (clean(link.textContent) || null)))
  );
}

/**
 * Job cards on a LinkedIn search results page (signed-in list or signed-out cards). Reads only what the page shows;
 * cards the list hasn't rendered yet have no title and are skipped.
 */
export function readJobCards(doc: Document): { jobs: JobCard[]; unrendered: number; hasNext: boolean } {
  const cards = new Map<string, Element>();
  for (const el of doc.querySelectorAll("[data-occludable-job-id], [data-job-id], [data-entity-urn*='jobPosting:']")) {
    const id = cardId(el);
    // The outer list item and the inner card share the id; the inner one has the content.
    if (id && (!cards.has(id) || cards.get(id)?.contains(el))) cards.set(id, el);
  }
  for (const a of doc.querySelectorAll<HTMLAnchorElement>("a[href*='/jobs/view/']")) {
    const id = a.getAttribute("href")?.match(JOB_VIEW)?.[1];
    if (id && !cards.has(id)) cards.set(id, a.closest("li, .base-card") ?? a);
  }

  const jobs: JobCard[] = [];
  let unrendered = 0;
  for (const [id, card] of cards) {
    const title = cardTitle(card);
    if (!title) {
      unrendered++;
      continue;
    }
    jobs.push({
      externalId: id,
      url: `https://www.linkedin.com/jobs/view/${id}`,
      title,
      company: text(
        card,
        ".artdeco-entity-lockup__subtitle, .base-search-card__subtitle, .job-card-container__primary-description",
      ),
      location: text(
        card,
        ".job-card-container__metadata-item, .job-search-card__location, .artdeco-entity-lockup__caption",
      ),
      // Footer items are separate elements whose text runs together ("PromotedEasy Apply"), so check each one.
      easyApply: [...card.querySelectorAll("li, span")].some((el) => /^easy apply$/i.test(clean(el.textContent))),
    });
  }

  const next = doc.querySelector<HTMLButtonElement>(
    "button[aria-label*='next' i].jobs-search-pagination__button--next, .artdeco-pagination__button--next, button[aria-label='View next page']",
  );
  const active = doc.querySelector(
    ".artdeco-pagination__indicator--number.active, li.selected[data-test-pagination-page-btn]",
  );
  const hasNext = Boolean((next && !next.disabled) || active?.nextElementSibling);
  return { jobs, unrendered, hasNext };
}

/** Scrolls virtualized result lists so every card renders, at a human pace. */
export async function renderAllCards(doc: Document, pauseMs = 120): Promise<void> {
  for (const item of doc.querySelectorAll("[data-occludable-job-id]")) {
    if (cardTitle(item)) continue;
    item.scrollIntoView({ block: "center" });
    await new Promise((r) => setTimeout(r, pauseMs));
  }
}

function applyButton(doc: Document): HTMLElement | null {
  const buttons = [
    ...doc.querySelectorAll<HTMLElement>("button.jobs-apply-button, .jobs-apply-button--top-card button"),
  ];
  return buttons.find(isVisible) ?? buttons[0] ?? null;
}

/** Where a LinkedIn job page's Apply button leads, without clicking when the page already says. */
export function readApplyTarget(doc: Document): ApplyTarget {
  const button = applyButton(doc);
  const label = clean(button?.getAttribute("aria-label") ?? button?.textContent);
  if (/\beasy apply\b/i.test(label)) return { kind: "easy_apply", url: null };

  // Signed-in pages embed the job's data, including the company's apply URL, in hidden <code> elements.
  for (const code of doc.querySelectorAll("code")) {
    const match = code.textContent?.match(/"companyApplyUrl"\s*:\s*("(?:[^"\\]|\\.)*")/);
    if (match?.[1]) {
      const url = JSON.parse(match[1]) as string;
      if (/^https?:\/\//.test(url)) return { kind: "external", url };
    }
  }
  // Signed-out pages link through /jobs/view/externalApply/…?url=<destination>.
  for (const a of doc.querySelectorAll<HTMLAnchorElement>("a[href*='externalApply']")) {
    const url = new URL(a.href, "https://www.linkedin.com").searchParams.get("url");
    if (url && /^https?:\/\//.test(url)) return { kind: "external", url };
  }
  return button ? { kind: "external_click", url: null } : { kind: "none", url: null };
}

/** Clicks the external Apply button; the background watches for the tab it opens. */
export function clickApply(doc: Document): boolean {
  const button = applyButton(doc);
  if (!button || /\beasy apply\b/i.test(clean(button.textContent))) return false;
  button.click();
  return true;
}
