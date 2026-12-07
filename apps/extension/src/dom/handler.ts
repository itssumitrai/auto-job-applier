import type { FieldValue, FormSnapshot } from "@aja/form-engine";
import { type ConfirmSummary, showConfirmBar } from "./confirm-bar.ts";
import { fillEntry, readValue, uploadFile } from "./fill.ts";
import { clickApply, readApplyTarget, readJobCards, renderAllCards } from "./job-pages.ts";
import { buildSnapshot, buttonKind, pageText, Registry } from "./snapshot.ts";
import { clean } from "./walk.ts";

/** Commands the background sends into each frame via chrome.scripting.executeScript. */
export type FrameCommand =
  | { op: "snapshot" }
  | { op: "text" }
  | { op: "fill"; fills: { fieldId: string; value: FieldValue }[] }
  | { op: "upload"; fieldId: string; file: { name: string; mimeType: string; base64: string } }
  | { op: "click"; elementId: string }
  | { op: "job_cards" }
  | { op: "apply_target" }
  | { op: "apply_click" }
  | { op: "confirm"; summary: ConfirmSummary; submitButtonId: string | null; dryRun: boolean };

export interface FillResult {
  fieldId: string;
  ok: boolean;
  error: string | null;
  valueAfter: FieldValue;
}

/** Runs commands against the frame's DOM, keeping one registry so ids from a snapshot stay valid for later calls. */
export function createFrameHandler(doc: Document) {
  let registry = new Registry();

  async function handle(cmd: FrameCommand): Promise<unknown> {
    switch (cmd.op) {
      case "snapshot": {
        registry = new Registry();
        return buildSnapshot(doc, registry) satisfies Omit<FormSnapshot, "ats"> & { ats: string | null };
      }
      case "text":
        return { url: doc.location?.href ?? "", title: doc.title, text: pageText(doc) };
      case "fill": {
        const results: FillResult[] = [];
        for (const { fieldId, value } of cmd.fills) {
          const entry = registry.fields.get(fieldId);
          if (!entry) {
            results.push({ fieldId, ok: false, error: "Unknown field id; take a new snapshot", valueAfter: null });
            continue;
          }
          try {
            await fillEntry(entry, value);
            results.push({ fieldId, ok: true, error: null, valueAfter: readValue(entry) });
          } catch (error) {
            results.push({ fieldId, ok: false, error: (error as Error).message, valueAfter: readValue(entry) });
          }
        }
        return results;
      }
      case "upload": {
        const entry = registry.fields.get(cmd.fieldId);
        if (!entry) return { ok: false, error: "Unknown field id; take a new snapshot" };
        try {
          uploadFile(entry, cmd.file);
          return { ok: true, error: null };
        } catch (error) {
          return { ok: false, error: (error as Error).message };
        }
      }
      case "click": {
        const button = registry.buttons.get(cmd.elementId);
        if (!button) return { ok: false, error: "Unknown element id; take a new snapshot" };
        const label =
          clean(button.getAttribute("aria-label") ?? (button as HTMLInputElement).value ?? "") ||
          clean(button.textContent);
        // Submitting is only possible through the confirm bar, after the user's click.
        if (buttonKind(label, button) === "submit") {
          return { ok: false, error: "This is a submit button. Use form_submit so the user can confirm." };
        }
        button.click();
        return { ok: true, error: null };
      }
      case "job_cards":
        await renderAllCards(doc);
        return readJobCards(doc);
      case "apply_target":
        return readApplyTarget(doc);
      case "apply_click":
        return clickApply(doc);
      case "confirm": {
        const decision = await showConfirmBar(doc, cmd.summary, cmd.dryRun);
        if (decision.decision === "reject") return { decision: "rejected", note: decision.note };
        if (cmd.dryRun) return { decision: "dry_run", note: null };
        const submit =
          (cmd.submitButtonId ? registry.buttons.get(cmd.submitButtonId) : undefined) ??
          [...registry.buttons.values()].find((b) => buttonKind(clean(b.textContent), b) === "submit");
        if (!submit) return { decision: "rejected", note: "Could not find the submit button; please submit manually." };
        submit.click();
        return { decision: "submitted", note: null };
      }
    }
  }

  return { handle };
}
