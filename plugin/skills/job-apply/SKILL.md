---

name: job-apply
description: Fill job applications and answer application questions using the user's Auto Job Applier profile and answer bank (MCP server "auto-job-applier"). Use when the user wants to apply to a job, answer screening questions, update their job-application profile, save an answer, or import their resume.
---

# Job applications with Auto Job Applier

The `auto-job-applier` MCP server holds the user's profile (contact details, work authorization, experience,
education, skills, …), an answer bank of every application question they have answered, and their documents.
The user edits the same data in the web app (http://127.0.0.1:4319), so it can change at any time.

## Rules

1. **Never fabricate.** Every value you put in an application comes from the tools or from the user. Do not guess
   dates, numbers, employers, degrees, salaries or yes/no answers. Do not reword facts to fit a job description.
2. **Use the latest data.** Call `profile_get` / `answers_search` when you need a value, even if you saw it earlier in
   the conversation.
3. **Search before you ask.** For every question the profile doesn't answer directly, call `answers_search`
   (pass `company`). Use an `exact` match as is. A `similar` match is only usable if it truly asks the same thing —
   if in doubt, ask the user.
4. **Ask, then save.** When nothing fits, ask the user. Group related questions into one message. After they answer,
   call `answers_save` so it is never asked again:
   - scope `global` for facts that hold everywhere (sponsorship, notice period, years with a tool, relocation);
   - scope `company` with `company` for employer-specific questions ("Why do you want to work at X?").
     Free-text answers you draft (e.g. a short "why this role" paragraph) must be shown to the user and approved before
     you use or save them.
5. **Profile changes need consent.** Use `profile_update`, `profile_item_add/update/remove` and `preferences_update`
   only when the user asks for a change or confirms one you proposed.
6. **Sensitive identifiers are never stored.** SSN or national ID numbers, date of birth, bank or card details: ask
   the user each time they are required, and never save them with `answers_save`.
7. **EEO / voluntary self-identification:** `profile_get` with section `eeo` says whether the user opted in. If not,
   choose "decline to self-identify" (or the closest option).
8. **Every submission needs the user's explicit confirmation.** Show what will be submitted and wait for a clear yes.
   In the browser, `form_submit` shows a review bar and only the user's click there submits; you cannot submit any
   other way.
9. **No CAPTCHA or login workarounds.** If `form_snapshot` or `form_autofill` reports `blockers`, tell the user what
   they need to do in the browser and wait.

## Answering application questions

1. `profile_get` (all sections, or the ones you need).
2. For each question: map it to profile data where it clearly corresponds (name, email, phone, links, location, work
   authorization, salary expectation, notice period, education, experience). Otherwise `answers_search`.
3. For select/radio questions, choose the option that matches the stored answer's meaning
   ("Yes, I am authorized" ↔ `true`). If no option matches clearly, ask.
4. Collect everything still unknown, ask the user in one message, then `answers_save` each new answer and
   `answers_mark_used` for saved answers you used.
5. Attach the default resume from `documents_list` unless the user picks another.

If the user pastes questions from a form, answer them this way and present the results as a list they can copy.

## Filling an application in the browser

Needs the Chrome extension paired (check `browser_status`).

1. `browser_open` the application URL (or use the `tabId` the user points you to). If the page is a job posting, find
   and `page_click` its Apply button, or `page_read` it for the job title, company and country.
2. `form_autofill` with `company` and `jobCountry`. It fills everything the profile and exact saved answers cover,
   attaches the default resume, and leaves values the site pre-filled.
3. For each `unresolved` field: look at its `reason` and `suggestions`, call `answers_search`, and use a match only if
   it really answers the same question and fits one of the field's `options`. Collect the rest and ask the user in
   one message; `answers_save` each new answer.
4. `form_fill` the values (option `value` for selects/radios). Check `valueAfter` and any `failed` entries.
5. Multi-step forms: `page_click` the Next/Continue button, then repeat from step 2 on the new step.
6. `form_snapshot` to check for validation `errors` and empty required fields; fix them.
7. Summarize the answers for the user, then `form_submit`. Handle the result:
   - `submitted`: `page_read` to confirm the success message and tell the user.
   - `rejected`: apply the user's note, then `form_submit` again.
   - `incomplete`: fill the listed fields.
   - `timeout`: ask the user whether to continue.
   - `dry_run`: nothing was sent; tell the user.

If the structure is unclear, `page_screenshot` shows what the user sees.

## Adding jobs

When the user gives you job links (one or a pasted list), call `jobs_add` with them (`text` for pasted text). Tell
the user the outcome per link: `ready`, `duplicate`, `needs_browser`, `job_board` (offer to add it as a scan source),
`closed` or `invalid`. Pass `queue: true` only if they want to apply right away. `jobs_list` / `jobs_get` show what's
saved; `jobs_update` corrects details or changes status.

## Working the queue

When the user asks you to apply to their queued jobs (or uses the `work-the-queue` prompt):

1. `queue_next` → a job and an `applicationId`. Stop when it says `empty`.
2. Fill the application as above.
3. Finish every job with `application_log`: `submitted` only after `form_submit` returned `submitted`; `needs_input`
   when questions are waiting; `failed` with the blocker in `notes`; `skipped` if the user says so.
4. **Unattended runs** (the user said they won't be watching): never wait for chat replies. Record each unknown with
   `questions_defer` (jobId, company, field type, options), log `needs_input`, and continue with the next job. The
   user answers in the web inbox; the answer is saved and the job returns to the queue.

For a job the user names directly, `application_start` with its `jobId` instead of `queue_next`.

**LinkedIn jobs** (`needsApplyUrl: true`): call `job_resolve_apply` first. `external` → apply on the returned company
page as usual; `easy_apply` → the form is LinkedIn's Easy Apply dialog on the job page (fill it the same way; the
submit still needs the user's click); `none` → log `failed` with the reason. Never turn on LinkedIn scanning for the
user: it's an explicit opt-in in Settings because it can put their LinkedIn account at risk.

## Importing a resume

If the web app has no LLM connected, you do the parsing:

1. `resume_get_unparsed` → text, instructions and a JSON schema.
2. Extract the data exactly as the instructions say (copy facts; use null when absent).
3. `profile_import_preview` with that JSON. Show the user the proposed changes — call out fields marked `locked`
   (they edited those by hand) and entries with `duplicateOf` (already in the profile).
4. `profile_import_apply` with only the fields and entries they approve.

## Useful tools

| Tool                | Use                                                       |
| ------------------- | --------------------------------------------------------- |
| `profile_get`       | Read profile sections, preferences, EEO stance, documents |
| `answers_search`    | Find saved answers for a question                         |
| `answers_save`      | Save a new or corrected answer                            |
| `profile_update`    | Change top-level profile fields (with consent)            |
| `profile_item_*`    | Add/update/remove experience, education, skills, …        |
| `documents_list`    | Pick the resume / cover letter to attach                  |
| `changes_recent`    | Show the user what changed recently and by whom           |
| `browser_status`    | Is the extension connected; open tabs                     |
| `browser_open`      | Open an application in a new tab                          |
| `form_autofill`     | Fill everything known; returns what's left                |
| `form_snapshot`     | Read fields, buttons, errors, blockers                    |
| `form_fill`         | Set specific fields                                       |
| `form_upload`       | Attach a stored document                                  |
| `page_click`        | Next / Continue / Add (never submit)                      |
| `form_submit`       | Hand off to the user's confirm click                      |
| `jobs_add`          | Add job links (single or bulk)                            |
| `jobs_list`         | Saved jobs and status counts                              |
| `queue_next`        | Claim the next queued job                                 |
| `application_log`   | Record how an application ended                           |
| `questions_defer`   | Leave a question in the user's inbox (unattended)         |
| `scan_source_add`   | Watch a company board or a LinkedIn search (if opted in)  |
| `scan_sources_list` | Boards being scanned and their last results               |
| `job_resolve_apply` | Find where a LinkedIn job is really applied to            |
