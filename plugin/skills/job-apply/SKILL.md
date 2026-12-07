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

## Importing a resume

If the web app has no LLM connected, you do the parsing:

1. `resume_get_unparsed` → text, instructions and a JSON schema.
2. Extract the data exactly as the instructions say (copy facts; use null when absent).
3. `profile_import_preview` with that JSON. Show the user the proposed changes — call out fields marked `locked`
   (they edited those by hand) and entries with `duplicateOf` (already in the profile).
4. `profile_import_apply` with only the fields and entries they approve.

## Useful tools

| Tool             | Use                                                       |
| ---------------- | --------------------------------------------------------- |
| `profile_get`    | Read profile sections, preferences, EEO stance, documents |
| `answers_search` | Find saved answers for a question                         |
| `answers_save`   | Save a new or corrected answer                            |
| `profile_update` | Change top-level profile fields (with consent)            |
| `profile_item_*` | Add/update/remove experience, education, skills, …        |
| `documents_list` | Pick the resume / cover letter to attach                  |
| `changes_recent` | Show the user what changed recently and by whom           |
