import { expect, type Page, test } from "@playwright/test";
import { type Harness, startHarness } from "./harness.ts";

let h: Harness;

test.beforeEach(async () => {
  h = await startHarness();
  const web = { source: "web" } as const;
  h.core.profile.update(
    {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      workAuthorization: [{ country: "United States", authorized: true, requiresSponsorship: false, status: null }],
    },
    web,
  );
  h.core.documents.add(
    { kind: "resume", filename: "ada-cv.pdf", mimeType: "application/pdf", content: Buffer.from("%PDF-1.4 test") },
    web,
  );
  // The fixture's form submits to nowhere; record the submit instead of navigating.
  await h.context.addInitScript(() => {
    document.addEventListener("submit", (event) => {
      event.preventDefault();
      document.body.dataset.submitted = "yes";
    });
  });
});

test.afterEach(async () => h.close());

async function openForm(): Promise<{ tabId: number; page: Page }> {
  const pageEvent = h.context.waitForEvent("page");
  const { tabId } = await h.call<{ tabId: number }>("browser_open", { url: h.fixtureUrl("greenhouse-basic.html") });
  const page = await pageEvent;
  await page.waitForLoadState();
  return { tabId, page };
}

test("fills a Greenhouse-style form from the profile, then waits for the user's click to submit", async () => {
  const { tabId, page } = await openForm();

  const plan = await h.call<{
    filled: { label: string }[];
    kept: { label: string }[];
    unresolved: { fieldId: string; label: string }[];
    failed: unknown[];
  }>("form_autofill", { tabId, company: "Acme" });

  expect(plan.failed).toEqual([]);
  expect(plan.kept.map((k) => k.label)).toEqual(["Phone"]);
  expect(plan.filled.map((f) => f.label)).toEqual(
    expect.arrayContaining(["First Name", "Last Name", "Email", "Resume/CV"]),
  );
  // Real DOM state, as the site's own scripts would see it.
  await expect(page.locator("#first_name")).toHaveValue("Ada");
  await expect(page.locator("#email")).toHaveValue("ada@example.com");
  await expect(page.locator("#q_auth")).toHaveValue("1");
  await expect(page.locator("input[name=sponsor][value=no]")).toBeChecked();
  expect(await page.locator("#resume").evaluate((el: HTMLInputElement) => el.files?.[0]?.name)).toBe("ada-cv.pdf");

  // What the profile can't answer is left for the LLM and the user.
  const why = plan.unresolved.find((u) => u.label.startsWith("Why do you want"));
  const privacy = plan.unresolved.find((u) => u.label.includes("privacy policy"));
  expect(why && privacy).toBeTruthy();
  // The LLM asked the user and saved the answer for next time.
  await h.call("answers_save", {
    question: why?.label,
    answer: "I love engines.",
    scope: "company",
    company: "Acme",
  });
  await h.call("form_fill", {
    tabId,
    fills: [
      { fieldId: why?.fieldId, value: "I love engines." },
      { fieldId: privacy?.fieldId, value: true },
    ],
  });
  await expect(page.locator("#why")).toHaveValue("I love engines.");

  // The LLM can't click submit itself.
  const snapshot = await h.call<{ buttons: { id: string; kind: string }[] }>("form_snapshot", { tabId });
  const submitId = snapshot.buttons.find((b) => b.kind === "submit")?.id;
  expect(await h.call("page_click", { tabId, elementId: submitId })).toMatchObject({ ok: false });
  expect(await page.evaluate(() => document.body.dataset.submitted)).toBeUndefined();

  // First review: the user declines (Enter on the focused "Not yet").
  const first = h.call("form_submit", { tabId, jobTitle: "Software Engineer", company: "Acme" });
  await page.locator("#aja-confirm-host").waitFor({ state: "attached" });
  await page.keyboard.press("Enter");
  expect(await first).toEqual({ decision: "rejected", note: null });
  expect(await page.evaluate(() => document.body.dataset.submitted)).toBeUndefined();

  // Second review: the user moves to "Submit application" and presses it.
  const second = h.call("form_submit", { tabId, jobTitle: "Software Engineer", company: "Acme" });
  await page.locator("#aja-confirm-host").waitFor({ state: "attached" });
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  expect(await second).toEqual({ decision: "submitted", note: null });
  expect(await page.evaluate(() => document.body.dataset.submitted)).toBe("yes");

  // Applying again: the saved answer is used, so the question isn't asked again.
  const again = await openForm();
  const rerun = await h.call<{ filled: { label: string; source: string }[]; unresolved: { label: string }[] }>(
    "form_autofill",
    { tabId: again.tabId, company: "Acme" },
  );
  expect(rerun.filled.find((f) => f.label.startsWith("Why do you want"))?.source).toBe("answer");
  expect(rerun.unresolved.map((u) => u.label)).toEqual(["I agree to the privacy policy"]);
  await expect(again.page.locator("#why")).toHaveValue("I love engines.");
});

test("dry run never submits, even when the user confirms", async () => {
  h.core.settings.update("app", { dryRun: true }, { source: "web" });
  const { tabId, page } = await openForm();
  await h.call("form_autofill", { tabId });

  const result = h.call("form_submit", { tabId, jobTitle: "Software Engineer" });
  await page.locator("#aja-confirm-host").waitFor({ state: "attached" });
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  expect(await result).toEqual({ decision: "dry_run", note: null });
  expect(await page.evaluate(() => document.body.dataset.submitted)).toBeUndefined();
});

test("page scripts cannot press the confirm button", async () => {
  const { tabId, page } = await openForm();
  await h.call("form_autofill", { tabId });
  const result = h.call<{ decision: string }>("form_submit", { tabId, jobTitle: "Software Engineer" });
  await page.locator("#aja-confirm-host").waitFor({ state: "attached" });

  // A hostile page can see the host element but not into the closed shadow root.
  const reachable = await page.evaluate(() => {
    const host = document.getElementById("aja-confirm-host");
    host?.click();
    host?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return host?.shadowRoot !== null;
  });
  expect(reachable).toBe(false);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.body.dataset.submitted)).toBeUndefined();

  await page.keyboard.press("Enter");
  expect((await result).decision).toBe("rejected");
});
