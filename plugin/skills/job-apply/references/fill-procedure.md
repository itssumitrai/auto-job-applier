# Filling one job application

Used by the `job-apply` skill directly (**interactive mode**) and by its subagents (**batch mode**).

- **Interactive mode:** ask the user about unknown fields as you go (batched per page), save answers to
  `~/job-apply/answers.md` (back it up first with the plugin's `scripts/backup.sh`), fill, continue.
- **Batch mode:** never ask the user and never write files. Fill what's known, collect what isn't, return the report.

In both modes: **never click the final Submit / Send application button.** "Next", "Continue", "Save and continue"
and "Add another" are fine.

**Consents** (privacy notices, arbitration or other agreements, acknowledgments, e-signatures, SMS opt-ins) are never
set in batch mode: list them in the report with their refs. Interactive: ask the user, and set only what they accept.

**Save tokens.** Locate fields with `find` or `read_page` (filter `interactive`), not screenshots. When you need to
see something, `zoom` on the region or take a screenshot at `scale: 0.5`. Group consecutive clicks, typing and reads
into one `browser_batch` call.

## 1. Load the data

Read `~/job-apply/profile.md` and `~/job-apply/answers.md` now (not from memory of an earlier read). Resume to
upload: the path you were given (a tailored resume for this job, when there is one); otherwise the default resume
under `## Documents` (relative to `~/job-apply/`; expand to an absolute path for uploads). Don't pick a tailored
resume yourself.

## 2. Open the application

1. If the Claude in Chrome tools aren't loaded, load them with one `ToolSearch` call:
   `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__form_input,mcp__claude-in-chrome__file_upload,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__browser_batch`.
2. Create a new tab (`tabs_create_mcp`) and `navigate` to the URL. Remember the tab id; use only that tab.
3. Read the page once (`get_page_text`) and keep only the company, role, location, and anything the form will need
   (in-office days, sponsorship policy). Don't read the posting again.
4. If it's a posting rather than the form, click its "Apply" / "Apply for this job" button. If that opens a new tab or
   another site, follow it. If the posting is closed, stop: status `failed`, note "posting closed". A LinkedIn
   listing (Easy Apply jobs from `linkedin-jobs`): "Easy Apply" opens the form in a dialog of several steps; fill it
   the same way and stop before its final "Submit application".
5. Blockers: CAPTCHA, "verify you are human", a login or account-creation wall, or an email-verification step.
   Don't try to get past them. Interactive: tell the user what to do in the browser and wait. Batch: stop with status
   `blocked` and the reason.

## 3. Map every field

Use `read_page` (filter interactive) or `find` to list the fields on the current page: label, type, required,
options, current value. Ignore fields the site already filled correctly.

For each field decide the value, in this order:

1. **Profile.** Name, email, phone, location parts, links, work authorization, sponsorship, salary, notice, start
   date, relocation, work arrangement, education, current employer/title (most recent role with `End: Present`),
   years of experience (sum of roles, overlaps counted once — round down), skills.
2. **Saved answer** in `answers.md` that asks the same thing (by meaning). Company-scoped answers only for that
   company.
3. **Unknown.** Collect it: label, type, options, required. Optional fields that nothing covers may be left empty —
   don't ask about them unless they look important (e.g. cover letter when the posting emphasizes it).

Matching options:

- Pick the option whose meaning matches the value: "Yes, I am authorized to work in the US" ↔ authorized = United
  States. Check the "No" reading first: "No, I am not authorized" contains "authorized".
- Countries/states by name or common alias (US, USA, United States of America).
- If no option clearly matches, treat it as unknown. Never pick the "closest" option for a fact.
- EEO questions: per the profile's EEO section; otherwise the "decline / prefer not to say" option. When the form
  splits a group the profile names (e.g. Asian → East / South / Southeast), use a saved answer for the sub-group, or
  treat it as unknown.

## 4. Fill

- Text, email, phone, textarea, native select, checkbox, radio: `form_input` with the element ref.
- **Resume / CV upload:** `file_upload` with the absolute resume path. Prefer a "Attach / Upload file" control over
  "paste resume text". If the site parses the resume and pre-fills fields, re-check those fields afterwards.
  If the upload is refused because the file isn't readable by this session, don't retry it and don't copy the file
  elsewhere. Interactive: grant access as in "Upload access" (formats.md), then upload again. Batch: fill
  everything else and report `BLOCKER: resume upload refused (needs upload access to ~/job-apply/documents)`.
- **Custom dropdowns / comboboxes** (React-Select, Greenhouse location autocomplete, Ashby/Lever selects): click the
  control with `computer`, type a few characters, wait for the list, click the matching option. Then read the field
  back to confirm the value stuck.
- **Yes/No as two buttons** (Ashby and other React forms): click the button; confirm it shows selected.
- **Dates:** follow the field's placeholder format (MM/DD/YYYY, month + year selects, …).
- **Workday:**
  - Dates (month / year spinbuttons): values set by script look right but fail validation ("Invalid Date: 10/").
    Click the **month** segment, `Backspace` twice, type `MM`; it jumps to the year — then click the **year**
    segment, `Backspace` ×4, type `YYYY`. Read the field back ("current value is 10/2019") before moving on.
  - "Autofill with Resume" parsing is unreliable: after it, check every work-experience and education entry against
    `profile.md` (titles cut short, missing dates, empty or garbled role descriptions, abbreviated school names,
    missing degree) and correct them from the profile, verbatim.
  - "Suggested" skills come from the parser: remove any the profile doesn't list, and say so in the review.
  - Dropdowns are buttons that open a `[role=option]` list: click the button, then the option whose text matches
    exactly; read the button label back.
- Phone fields with a separate country-code select: set the country first, then the national number without the
  country code (if the site pre-fills "+1 (555) 010-0000" in the number field, replace it with "(555) 010-0000").
- After filling a page, read it back: required fields empty? validation errors shown? Fix them.

## 5. Unknown fields

- **Interactive:** ask the user about all of this page's unknowns in one go (`AskUserQuestion` with the field's
  options when it has them; free text otherwise). For "why this company / role" or cover letters, offer to draft one
  from `profile.md` + the job description; show the draft and use it only once approved. Save each answer to
  `answers.md` (`global` for facts true everywhere, `company: <Name>` for employer-specific ones), then fill.
- **Batch:** leave them empty, record them for the report, and continue to fill everything else on the page and on
  later pages if the form lets you move on. If a required unknown blocks "Next", stop there.

## 6. Multi-page forms

Click "Next" / "Continue" and repeat steps 3–5 for each page until the page with the final submit button (or a
review page) is reached, everything known is filled and there are no validation errors. Do not click submit.

## 7. Report (batch mode — your final message)

Keep it short: one line per item, no prose.

```
JOB: <Company> — <Role> (<location>)
URL: <application URL>
TAB: <tab id>
STATUS: ready | needs_answers | blocked | failed
BLOCKER: <what the user must do, or —>
FILLED: <label>=<value>; <label>=<value>; …  (mark values from answers.md or the site with *)
RESUME: <file name> | not attached (<why>)
UNKNOWN:
- <label> | <type> | required | options: <a / b / c or —> | ref
CONSENTS:
- <short text> | <type> | required | ref
NOTES: <only what the user must know: values you changed, fields you couldn't set, posting caveats>
```

When the main agent sends answers, fill them in the same tab, continue through the remaining pages, and reply with
only what changed (`FILLED`, `UNKNOWN`, `CONSENTS`, `STATUS`).
