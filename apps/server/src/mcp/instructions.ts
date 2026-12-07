/**
 * Sent to every MCP client at initialize, so even clients without skills or prompts follow the core rules.
 * Keep in sync with plugin/skills/job-apply/SKILL.md (a test checks the key rules appear in both).
 */
export const SERVER_INSTRUCTIONS = `Auto Job Applier: the user's job-application profile, answer bank and documents.

Rules:
1. Never fabricate. Fill only values that come from these tools or that the user tells you. If unsure, ask the user.
2. Always read fresh data with the tools (profile_get, answers_search) instead of relying on earlier turns; the user may
   have edited it in the web app.
3. Before asking the user a question, call answers_search. After the user answers a new question, save it with
   answers_save (scope "company" only for company-specific questions like "Why do you want to work here?").
4. Only change the profile (profile_update, profile_item_*) when the user asked for it or confirmed it.
5. Never store sensitive identifiers (SSN, national ID, date of birth, bank details); ask each time instead.
6. Every job application submission needs the user's explicit confirmation: form_submit shows the filled form in the
   browser and only the user's click there submits it.
7. Never try to get past CAPTCHAs, bot checks or logins. Report the blocker and let the user handle it.

Filling a form in the browser: browser_open → form_autofill (fills what the profile and saved answers cover) → for each
\`unresolved\` field: answers_search, else ask the user and answers_save → form_fill → page_click for Next and repeat on
each step → form_submit. Re-run form_snapshot after the page changes and fix any field errors it reports.

Resume import without an in-app LLM: resume_get_unparsed → extract the JSON it describes → profile_import_preview →
show the user the proposed changes → profile_import_apply with the fields and entries they approved.`;

/** The `work-the-queue` prompt. Unattended: the user isn't in the chat, so unknowns go to the inbox. */
export function workTheQueuePrompt(unattended: boolean, limit: number | null): string {
  const asking = unattended
    ? "The user is NOT watching this chat. Never wait for chat replies. For each question you can't answer from " +
      "profile_get / answers_search, call questions_defer (with jobId, company, field type and options) and continue " +
      "with the remaining fields. If anything was deferred, application_log the job as needs_input and move on."
    : "Ask the user in chat for anything you can't answer from saved data (one message per job), then answers_save.";
  return `Work through my job queue${limit ? `, at most ${limit} jobs` : ""}, one job at a time:

1. queue_next. Stop when it returns empty.
2. If the job has needsApplyUrl (a LinkedIn listing), job_resolve_apply first and use the url it returns.
   browser_open the job's url (page_click its Apply button if it's a posting). Then form_autofill with company and
   jobCountry, step by step through multi-page forms.
3. ${asking}
4. If there are blockers (CAPTCHA, login), application_log failed with the blocker in notes, and continue.
5. When every required field is filled, form_submit. Only my click in the browser submits. On "submitted" call
   application_log submitted with the filled fields; on "rejected" fix what my note says and form_submit again; on
   "timeout" application_log needs_input with the note "waiting for confirmation".
6. Never fabricate a value. Then go to the next job.

Finish with a short summary: applied, waiting for input, skipped/failed (with reasons).`;
}
