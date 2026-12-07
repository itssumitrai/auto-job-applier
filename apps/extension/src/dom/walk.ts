/** All elements matching `selector`, including inside open shadow roots (custom-element-heavy ATS pages). */
export function deepQueryAll<T extends Element>(root: ParentNode, selector: string): T[] {
  const out: T[] = [...root.querySelectorAll<T>(selector)];
  for (const el of root.querySelectorAll("*")) {
    if (el.shadowRoot) out.push(...deepQueryAll<T>(el.shadowRoot, selector));
  }
  return out;
}

/** Visible to the user: rendered with size and not hidden by CSS. jsdom has no layout, so it only checks CSS there. */
export function isVisible(el: Element): boolean {
  const html = el as HTMLElement;
  if (html.hidden || el.closest("[hidden],[aria-hidden='true']")) return false;
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (style && (style.display === "none" || style.visibility === "hidden")) return false;
  const rect = el.getBoundingClientRect();
  const hasLayout = rect.width > 0 || rect.height > 0;
  // jsdom reports zero-size rects for everything; treat that environment as visible.
  return hasLayout || el.ownerDocument.defaultView?.navigator.userAgent.includes("jsdom") === true;
}

export const clean = (text: string | null | undefined) =>
  (text ?? "")
    .replace(/\s+/g, " ")
    // Required markers: "First Name *", "Full name✱".
    .replace(/(\s*[*✱])+\s*$/, "")
    .trim();
