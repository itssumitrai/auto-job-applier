import type { FieldValue } from "@aja/form-engine";
import type { Entry } from "./snapshot.ts";
import { clean } from "./walk.ts";

/**
 * Sets a value the way a user would, so framework-controlled inputs (React, Vue, Angular) notice: use the native
 * setter (bypassing React's value tracker), then fire input/change/blur.
 */
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto = Object.getPrototypeOf(el) as object;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function focusAndBlur(el: HTMLElement, action: () => void): void {
  el.focus();
  action();
  el.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Custom dropdowns (react-select, Workday): open, type, then click the option whose text matches. */
async function fillCombobox(el: HTMLElement, value: string): Promise<void> {
  el.click();
  const input = el instanceof HTMLInputElement ? el : el.querySelector("input");
  if (input) setNativeValue(input, value);
  for (let attempt = 0; attempt < 10; attempt++) {
    await sleep(100);
    const options = [...el.ownerDocument.querySelectorAll<HTMLElement>("[role='option']")];
    const wanted = value.toLowerCase();
    const match =
      options.find((o) => clean(o.textContent).toLowerCase() === wanted) ??
      options.find((o) => clean(o.textContent).toLowerCase().includes(wanted));
    if (match) {
      match.click();
      return;
    }
  }
  const seen = [...el.ownerDocument.querySelectorAll("[role='option']")].map((o) => clean(o.textContent)).slice(0, 30);
  el.ownerDocument.activeElement instanceof HTMLElement && el.ownerDocument.activeElement.blur();
  throw new Error(
    seen.length
      ? `No option matching "${value}"; options shown: ${seen.join(" | ")}`
      : `No options appeared for "${value}"; the dropdown may need different text`,
  );
}

/** Current value of an entry, read back after filling to confirm it stuck. */
export function readValue(entry: Entry): FieldValue {
  if (entry.kind === "group") {
    const checked = entry.els.flatMap((e, i) => (e.checked ? [entry.values[i] ?? e.value] : []));
    return entry.els[0]?.type === "radio" ? (checked[0] ?? null) : checked;
  }
  if (entry.kind === "buttons") {
    return [...entry.buttons].find(([, b]) => b.getAttribute("aria-pressed") === "true")?.[0] ?? null;
  }
  const el = entry.el;
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox") return el.checked;
    if (el.type === "file") return el.files?.[0]?.name ?? null;
    return el.value || null;
  }
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return el.value || null;
  return clean(el.textContent) || null;
}

export async function fillEntry(entry: Entry, value: FieldValue): Promise<void> {
  if (entry.kind === "group") {
    const wanted = new Set(Array.isArray(value) ? value : value === null || typeof value === "boolean" ? [] : [value]);
    const known = new Set(entry.values);
    const unknown = [...wanted].filter((w) => !known.has(w));
    if (unknown.length)
      throw new Error(`"${unknown.join(", ")}" is not an option; options: ${entry.values.join(" | ")}`);
    entry.els.forEach((input, i) => {
      const shouldCheck = wanted.has(entry.values[i] ?? "");
      if (input.checked !== shouldCheck && (input.type === "checkbox" || shouldCheck)) input.click();
    });
    if (wanted.size > 0 && !entry.els.some((e, i) => wanted.has(entry.values[i] ?? "") && e.checked)) {
      throw new Error("Option could not be selected");
    }
    return;
  }
  if (entry.kind === "buttons") {
    const key = value === true ? "yes" : value === false ? "no" : String(value).toLowerCase();
    const button = entry.buttons.get(key);
    if (!button) throw new Error(`"${String(value)}" is not an option; options: yes | no`);
    if (button.getAttribute("aria-pressed") !== "true") button.click();
    return;
  }

  const el = entry.el;
  if (el instanceof HTMLInputElement && el.type === "checkbox") {
    if (el.checked !== Boolean(value)) el.click();
    return;
  }
  if (el instanceof HTMLInputElement && el.type === "file") throw new Error("Use upload for file inputs");
  const text = Array.isArray(value) ? value.join(", ") : value === null ? "" : String(value);

  if (el instanceof HTMLSelectElement) {
    if (![...el.options].some((o) => o.value === text)) throw new Error(`"${text}" is not an option`);
    focusAndBlur(el, () => setNativeValue(el, text));
    return;
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete") === "list") {
      await fillCombobox(el, text);
      return;
    }
    focusAndBlur(el, () => setNativeValue(el, text));
    return;
  }
  await fillCombobox(el, text);
}

/** Attaches a file to an <input type=file> through DataTransfer, which fires the same events as a real pick. */
export function uploadFile(entry: Entry, file: { name: string; mimeType: string; base64: string }): void {
  if (entry.kind !== "single" || !(entry.el instanceof HTMLInputElement) || entry.el.type !== "file") {
    throw new Error("Not a file input");
  }
  const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
  const transfer = new DataTransfer();
  transfer.items.add(new File([bytes], file.name, { type: file.mimeType }));
  entry.el.files = transfer.files;
  entry.el.dispatchEvent(new Event("input", { bubbles: true }));
  entry.el.dispatchEvent(new Event("change", { bubbles: true }));
}
