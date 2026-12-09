---
name: job-apply
description: Apply to jobs in the user's own Chrome (via Claude in Chrome) using their local profile in ~/.job-apply/ — one URL, or a batch of URLs filled in parallel. Fills the form, asks the user in the terminal for anything unknown (and saves the answer), then asks for confirmation before submitting. Use when the user gives job or application links and wants to apply, or asks to batch-apply.
---

# Apply to jobs

Uses the files written by the `job-profile` skill (`~/.job-apply/profile.md`, `answers.md`, `documents/`,
`applications.md`; formats in that skill's `references/formats.md`) and the Claude in Chrome browser tools.

## Rules

1. **Never fabricate.** Every value comes from `profile.md`, `answers.md`, or the user in this conversation. No
   guessed dates, numbers, yes/no answers or salaries. Don't reword facts to fit the job description.
2. **Every submit needs an explicit "yes" from the user for that specific job, in this conversation.** Show what will
   be submitted first. Never click a Submit/Send/Apply-final button otherwise — not to "test", not because an
   earlier job was approved. Subagents never submit.
3. **No CAPTCHA, bot-check or login workarounds.** Stop, tell the user what to do in the browser, wait for them.
4. **Sensitive identifiers** (SSN / national ID, date of birth, bank/card details) are asked each time and never
   saved.
5. **EEO / self-identification:** follow the profile's EEO section; if it says not to share, choose "Decline to
   self-identify" (or the closest option).
6. **Save what you learn.** Every new answer the user gives goes into `answers.md` (backup to `history/` first) with
   scope `global` or `company: <Name>`, so it's never asked again.
7. **Free-text answers you draft** (cover letter, "why us") are shown to the user and approved before use, then saved
   with `company` scope.

## Before you start

1. If `~/.job-apply/profile.md` doesn't exist, run the `job-profile` set-up first, then continue.
2. Load the browser tools in one `ToolSearch` call:
   `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__form_input,mcp__claude-in-chrome__file_upload,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__get_page_text`.
   If they don't exist, tell the user to install/enable the Claude in Chrome extension and stop.
3. **Check upload access before filling anything.** Resume uploads are refused unless `~/.job-apply/documents` is a
   folder this session may read. If the environment info doesn't list it as a working directory, ask the user to type
   `/add-dir ~/.job-apply/documents` at the prompt (a slash command, not `! …` in the shell), and wait until they
   have. For all projects at once, they can add `"~/.job-apply/documents"` to `permissions.additionalDirectories`
   in `~/.claude/settings.json` themselves. Never copy the resume elsewhere to work around it.
4. Call `tabs_context_mcp` once. Work only in tabs you create.
5. Collect the URLs (from the message, a pasted list, or a file). Normalize them and drop duplicates. Check
   `applications.md`: for any URL already `submitted`, ask whether to apply again.

## One job

Follow [references/fill-procedure.md](references/fill-procedure.md) yourself, in **interactive mode**: when a field
is unknown, ask the user right away (batched per form page), save the answer, fill it, and carry on. Then do the
**Review and submit** step below for that job.

## Several jobs (batch, in parallel)

1. **Fill in parallel.** Start one `general-purpose` subagent per job with the `Agent` tool — all in a single message
   so they run concurrently, at most 4 at a time (start the next ones as earlier ones finish). Give each this
   prompt, filled in:

   > Fill (do not submit) the job application at <URL>. Follow the procedure in
   > `<absolute path of this skill's directory>/references/fill-procedure.md` in **batch mode**. The user's data is in
   > `~/.job-apply/`. Read-only: don't edit any file there. Never click the final submit button. Return the report
   > described at the end of the procedure.

2. **Ask once.** Merge every subagent's `unknown` questions. Deduplicate by meaning across jobs (one answer for
   "sponsorship" covers all of them); keep company-specific questions per company. Ask the user in as few batches as
   possible (`AskUserQuestion` with the form's options when there are any). Save each answer to `answers.md`.
3. **Finish filling.** Send each subagent its answers with `SendMessage` (it continues with the tab it already has) and
   wait for the updated reports. If a subagent can't be reached, fill the remaining fields yourself in its tab.
   Repeat 2–3 if new pages bring new questions.
4. **Blocked jobs** (CAPTCHA, login, closed posting, unsupported flow): list them with what the user needs to do. Once
   the user says it's handled, continue that job yourself in interactive mode.
5. **Review and submit** all the `ready` jobs together (below).

## Review and submit

1. For each ready job, show: company, role, tab, and a compact table of field → value (abbreviate long text; call
   out anything you drafted, any "decline" choices and the attached resume file).
2. Ask which to submit (`AskUserQuestion` multi-select of the ready jobs, plus "none"). The user may also ask for
   changes first — make them, then show that job again.
3. For each approved job, switch to its tab, re-check that required fields are still filled, click the final submit
   button, and read the page to confirm success (a thank-you message or confirmation). If a CAPTCHA appears on
   submit, hand it to the user.
4. Update `applications.md` for every job touched: `submitted`, `ready` (user chose not to submit yet — the tab stays
   open), `blocked`, `skipped`, or `failed`, with a short note.
5. End with a summary: submitted, waiting, blocked (and what's needed).
