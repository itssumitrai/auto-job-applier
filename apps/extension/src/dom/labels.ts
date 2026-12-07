import { clean } from "./walk.ts";

function textOf(el: Element | null): string {
  if (!el) return "";
  // Skip nested controls so a label wrapping its input doesn't include the input's options.
  const copy = el.cloneNode(true) as Element;
  for (const control of copy.querySelectorAll("input,select,textarea,button,[aria-hidden='true']")) control.remove();
  return clean(copy.textContent);
}

/**
 * The human-readable question for a control, trying the most explicit sources first: aria-labelledby, aria-label,
 * <label for>, a wrapping <label>, the group's legend, then nearby text in the field's container.
 */
export function resolveLabel(el: Element, groupRoot?: Element | null): string {
  const doc = el.ownerDocument;
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const text = clean(
      labelledBy
        .split(/\s+/)
        .map((id) => textOf(doc.getElementById(id)))
        .join(" "),
    );
    if (text) return text;
  }
  if (groupRoot) {
    const groupLabel = groupQuestion(groupRoot);
    if (groupLabel) return groupLabel;
  }
  const aria = el.getAttribute("aria-label");
  if (aria?.trim()) return clean(aria);
  if (el.id) {
    const forLabel = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (forLabel && textOf(forLabel)) return textOf(forLabel);
  }
  const wrapping = el.closest("label");
  if (wrapping && textOf(wrapping)) return textOf(wrapping);

  // Walk up a few levels looking for a container whose own text (minus controls) reads like a question.
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
    const text = textOf(node);
    if (text && text.length < 300) return text;
  }
  return clean(el.getAttribute("placeholder") ?? el.getAttribute("name") ?? "");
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

/** The question for a radio/checkbox group: legend, aria label, a label that isn't an option's, or the text before. */
function groupQuestion(root: Element): string {
  const aria = root.getAttribute("aria-label");
  if (aria?.trim()) return clean(aria);
  const labelledBy = root.getAttribute("aria-labelledby");
  if (labelledBy) {
    const text = textOf(root.ownerDocument.getElementById(labelledBy));
    if (text) return text;
  }
  const legend = root.querySelector("legend,[role='heading']");
  if (legend && textOf(legend)) return textOf(legend);
  const questionLabel = [...root.querySelectorAll("label")].find((l) => !l.querySelector("input") && !l.htmlFor);
  if (questionLabel && textOf(questionLabel)) return textOf(questionLabel);
  return textOf(root.previousElementSibling);
}
