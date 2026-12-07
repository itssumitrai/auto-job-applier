import { clean } from "./walk.ts";

const CONTROLS = "input,select,textarea,button,[role='combobox'],[role='listbox'],[role='option']";

function hiddenByStyle(el: Element): boolean {
  if ((el as HTMLElement).hidden || el.getAttribute("aria-hidden") === "true") return true;
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return style?.display === "none" || style?.visibility === "hidden";
}

/**
 * Text a user can read inside `el`: skips controls, hidden elements and anything `skip` rejects, and separates text
 * nodes with spaces so "Hispanic or Latino" + "A person of…" don't run together.
 */
export function visibleText(el: Element | null, skip?: (el: Element) => boolean): string {
  if (!el) return "";
  const parts: string[] = [];
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) parts.push(child.textContent ?? "");
      else if (child.nodeType === 1) {
        const e = child as Element;
        if (e.matches(CONTROLS) || hiddenByStyle(e) || skip?.(e)) continue;
        walk(e);
      }
    }
  };
  walk(el);
  return clean(parts.join(" "));
}

/** Labels that name the button next to a file input rather than the question ("Attach", "Upload"). */
const ACTION_LABEL = /^(attach|upload|browse|choose( a)? file|select( a)? file|add file|drop files?( here)?)$/i;

function byIds(doc: Document, ids: string | null): string {
  if (!ids) return "";
  return clean(
    ids
      .split(/\s+/)
      .map((id) => visibleText(doc.getElementById(id)))
      .join(" "),
  );
}

/**
 * The human-readable question for a control, trying the most explicit sources first: aria-labelledby, aria-label,
 * <label for>, a wrapping <label>, then nearby text in the field's container.
 */
export function resolveLabel(el: Element): string {
  const doc = el.ownerDocument;
  const labelledBy = byIds(doc, el.getAttribute("aria-labelledby"));
  if (labelledBy) return labelledBy;

  const isFile = el instanceof HTMLInputElement && el.type === "file";
  if (isFile) {
    // Greenhouse & co.: <div role="group" aria-labelledby="upload-label-resume"> around the hidden input.
    const group = el.closest("[role='group'][aria-labelledby]");
    const groupLabel = byIds(doc, group?.getAttribute("aria-labelledby") ?? null);
    if (groupLabel) return groupLabel;
  }

  const candidates: string[] = [];
  const aria = el.getAttribute("aria-label");
  if (aria?.trim()) candidates.push(clean(aria));
  if (el.id) {
    for (const label of doc.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`)) candidates.push(labelText(label));
  }
  const wrapping = el.closest("label");
  if (wrapping) candidates.push(labelText(wrapping));
  const usable = candidates.find((text) => text && !(isFile && ACTION_LABEL.test(text)));
  if (usable) return usable;

  // Walk up a few levels looking for a container whose own text reads like a question.
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
    const text = visibleText(node, (e) => e.tagName === "LABEL" && ACTION_LABEL.test(clean(e.textContent)));
    if (text && text.length < 300) return text;
  }
  return clean(el.getAttribute("placeholder") ?? el.getAttribute("name") ?? "");
}

/** A label's text; screen-reader-only labels count, since they name the control. */
function labelText(label: Element): string {
  const own = visibleText(label);
  return own || clean(label.textContent);
}

/** The lowest element containing every member. */
export function commonAncestor(members: Element[]): Element | null {
  const [first, ...rest] = members;
  let node = first?.parentElement ?? null;
  while (node && !rest.every((m) => node?.contains(m))) node = node.parentElement;
  return node;
}

/**
 * The question for a radio/checkbox group: an explicit group label, else the nearest text around the options that
 * isn't one of the options' own labels.
 */
export function groupQuestion(members: HTMLInputElement[]): string {
  const doc = members[0]?.ownerDocument;
  if (!doc) return "";
  const explicit = members[0]?.closest("fieldset,[role='radiogroup'],[role='group']");
  if (explicit) {
    const text =
      byIds(doc, explicit.getAttribute("aria-labelledby")) ||
      clean(explicit.getAttribute("aria-label")) ||
      visibleText(explicit.querySelector(":scope > legend"));
    if (text) return text;
  }

  const optionLabels = new Set<Element>();
  for (const m of members) {
    const wrapping = m.closest("label");
    if (wrapping) optionLabels.add(wrapping);
    if (m.id) for (const l of doc.querySelectorAll(`label[for="${CSS.escape(m.id)}"]`)) optionLabels.add(l);
  }
  // Labels of the options (or of other inline controls like Lever's "Custom") aren't the question.
  const isOptionLabel = (e: Element) =>
    optionLabels.has(e) || (e.tagName === "LABEL" && e.querySelector("input") !== null);

  let node = commonAncestor(members);
  for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
    const text = visibleText(node, isOptionLabel);
    if (text && text.length < 400) return text;
  }
  return "";
}

/** The label of one option in a radio/checkbox group. */
export function optionLabel(input: HTMLInputElement): string {
  if (input.id) {
    const label = input.ownerDocument.querySelector(`label[for="${CSS.escape(input.id)}"]`);
    if (label) return labelText(label);
  }
  const wrapping = input.closest("label");
  if (wrapping) return labelText(wrapping);
  return clean(input.getAttribute("aria-label") ?? input.value);
}

/** The nearest section heading or fieldset legend above a control, e.g. "Voluntary Self-Identification". */
export function resolveSection(el: Element): string | null {
  const fieldset = el.closest("fieldset");
  const legend = fieldset?.querySelector(":scope > legend");
  if (legend && fieldset?.parentElement?.closest("fieldset")) return clean(legend.textContent);
  const section = el.closest("section,[role='group'],[data-section]");
  const heading = section?.querySelector("h1,h2,h3,h4");
  return heading ? clean(heading.textContent) : null;
}
