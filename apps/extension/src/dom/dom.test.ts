import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { FillResult } from "./handler.ts";
import { createFrameHandler } from "./handler.ts";
import type { buildSnapshot } from "./snapshot.ts";

const fixture = readFileSync(resolve(__dirname, "../../../../fixtures/forms/greenhouse-basic.html"), "utf8");
type Snap = ReturnType<typeof buildSnapshot>;

let handler: ReturnType<typeof createFrameHandler>;
let snap: Snap;
const byLabel = (label: string) => {
  const f = snap.fields.find((x) => x.label.startsWith(label));
  if (!f) throw new Error(`no field ${label}: ${snap.fields.map((x) => x.label).join(" | ")}`);
  return f;
};

beforeEach(async () => {
  document.documentElement.innerHTML = fixture.replace(/^<!doctype html>/i, "");
  handler = createFrameHandler(document);
  snap = (await handler.handle({ op: "snapshot" })) as Snap;
});

describe("snapshot", () => {
  it("describes the form's controls with labels, types and requiredness", () => {
    expect(snap.fields.map((f) => [f.label, f.type, f.required])).toEqual([
      ["First Name", "text", true],
      ["Last Name", "text", true],
      ["Email", "email", true],
      ["Phone", "tel", false],
      ["Resume/CV", "file", false],
      ["Are you legally authorized to work in the United States?", "select", true],
      ["Will you now or in the future require sponsorship?", "radio", false],
      ["Why do you want to work at Acme?", "textarea", false],
      ["I agree to the privacy policy", "checkbox", false],
    ]);
    expect(byLabel("Phone").currentValue).toBe("+1 555 9999");
    expect(byLabel("Will you").options).toEqual([
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ]);
  });

  it("classifies buttons and finds no blockers", () => {
    expect(snap.buttons.find((b) => b.label === "Submit Application")?.kind).toBe("submit");
    expect(snap.blockers).toEqual([]);
  });

  it("reports a CAPTCHA as a blocker", async () => {
    document.body.insertAdjacentHTML("beforeend", '<div class="cf-turnstile" data-sitekey="x"></div>');
    const again = (await handler.handle({ op: "snapshot" })) as Snap;
    expect(again.blockers.map((b) => b.kind)).toEqual(["captcha"]);
  });
});

describe("fill", () => {
  it("fills text, select, radio, checkbox and fires input/change events", async () => {
    const events: string[] = [];
    document.getElementById("first_name")?.addEventListener("input", () => events.push("input"));
    document.getElementById("first_name")?.addEventListener("change", () => events.push("change"));

    const results = (await handler.handle({
      op: "fill",
      fills: [
        { fieldId: byLabel("First Name").id, value: "Ada" },
        { fieldId: byLabel("Are you legally").id, value: "1" },
        { fieldId: byLabel("Will you").id, value: "no" },
        { fieldId: byLabel("I agree").id, value: true },
        { fieldId: byLabel("Are you legally").id, value: "maybe" },
        { fieldId: "f999", value: "x" },
      ],
    })) as FillResult[];

    expect(results.map((r) => [r.ok, r.valueAfter])).toEqual([
      [true, "Ada"],
      [true, "1"],
      [true, "no"],
      [true, true],
      [false, "1"],
      [false, null],
    ]);
    expect(results[4]?.error).toContain("not an option");
    expect(events).toEqual(["input", "change"]);
  });

  it("attaches files through DataTransfer when available", async () => {
    if (typeof DataTransfer === "undefined") return; // jsdom lacks DataTransfer; covered by Playwright e2e.
    const result = await handler.handle({
      op: "upload",
      fieldId: byLabel("Resume").id,
      file: { name: "cv.pdf", mimeType: "application/pdf", base64: btoa("pdf") },
    });
    expect(result).toEqual({ ok: true, error: null });
  });
});

describe("submit guard", () => {
  it("refuses to click submit buttons directly", async () => {
    let submitted = false;
    document.querySelector("form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      submitted = true;
    });
    const submit = snap.buttons.find((b) => b.kind === "submit");
    const result = await handler.handle({ op: "click", elementId: submit?.id ?? "" });
    expect(result).toMatchObject({ ok: false });
    expect(submitted).toBe(false);
  });

  it("ignores synthetic clicks on the confirm bar and lets the user decline", async () => {
    const pending = handler.handle({
      op: "confirm",
      summary: { title: "Engineer", company: "Acme", fields: [{ label: "Email", value: "a@b.c" }] },
      submitButtonId: null,
      dryRun: false,
    });
    const host = document.getElementById("aja-confirm-host");
    expect(host).not.toBeNull();
    // The shadow root is closed, so page scripts can't reach the buttons; a forged click on the host does nothing.
    expect(host?.shadowRoot).toBeNull();
    host?.click();
    const settled = await Promise.race([
      pending.then(() => "settled"),
      new Promise((r) => setTimeout(() => r("open"), 50)),
    ]);
    expect(settled).toBe("open");
  });
});
