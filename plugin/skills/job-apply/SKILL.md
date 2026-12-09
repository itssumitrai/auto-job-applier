---
name: job-apply
description: Apply to jobs in the user's own Chrome (via Claude in Chrome) using their local profile in ~/job-apply/ — one URL, or a batch of URLs filled in parallel. Fills the form, asks the user in the terminal for anything unknown (and saves the answer), then asks for confirmation before submitting. Use when the user gives job or application links and wants to apply, or asks to batch-apply.
---

# Apply to jobs

Uses the files written by the `job-profile` skill (`~/job-apply/profile.md`, `answers.md`, `documents/`,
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

1. If only `~/.job-apply/` exists (older versions), move it as described at the top of the `job-profile` skill's
   formats.md. If `~/job-apply/profile.md` doesn't exist, run the `job-profile` set-up first, then continue.
2. Load the browser tools in one `ToolSearch` call:
   `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__form_input,mcp__claude-in-chrome__file_upload,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__browser_batch`.
   If they don't exist, tell the user to install/enable the Claude in Chrome extension and stop.
3. **Check upload access before filling anything.** Resume uploads are refused unless `~/job-apply/documents` is a
   folder this session may read. If the environment info doesn't list it as a working directory, ask the user to type
   `/add-dir ~/job-apply/documents` at the prompt (a slash command, not `! …` in the shell), and wait until they
   have. For all projects at once, they can add `"~/job-apply/documents"` to `permissions.additionalDirectories`
   in `~/.claude/settings.json` themselves. Never copy the resume elsewhere to work around it.
4. Call `tabs_context_mcp` once. Work only in tabs you create.
5. Collect the URLs (from the message, a pasted list, or a file). Normalize them and drop duplicates. Check
   `applications.md`: for any URL already `submitted`, ask whether to apply again.
6. **Pick the resume for each job.** Look for `~/job-apply/documents/tailored/*/tailoring.md` whose `URL:` is this
   posting (formats.md, "Tailored resumes"). `Status: approved` → upload that PDF instead of the default resume.
   `draft` → ask whether to finish reviewing it (`resume-tailor` skill) or use the default. None → offer once, for
   all the jobs together: "Tailor your resume to these job descriptions first?" (default resume / tailor). If they
   choose to tailor, run the `resume-tailor` skill for each job (each needs their review) before filling. Never
   attach a tailored resume the user hasn't approved.
7. **Batch only: ask the usual questions first.** Before starting subagents, check `answers.md` for answers most
   forms ask: how you heard about the job, 18 or older, worked for this company before, citizenship / export-control
   status, and in-office commute for the listed locations. Ask the missing ones in one `AskUserQuestion` call and save
   them, so subagents don't stop on them.

Spend few tokens yourself as well: in the browser prefer `find` / `read_page` over screenshots (`scale: 0.5` or
`zoom` when you must look), and group actions with `browser_batch`.

## One job

Follow [references/fill-procedure.md](references/fill-procedure.md) yourself, in **interactive mode**: when a field
is unknown, ask the user right away (batched per form page), save the answer, fill it, and carry on. Then do the
**Review and submit** step below for that job.

## Several jobs (batch, in parallel)

1. **Fill in parallel.** Start one subagent per job with the `Agent` tool: `subagent_type: "auto-job-applier:job-filler"`
   and `model: "sonnet"` (if that agent type isn't available, use `general-purpose` with `model: "sonnet"`). Send
   them all in one message so they run concurrently, at most 4 at a time; start the next ones as earlier ones
   finish. Prompt, filled in:

   > Fill (do not submit) <URL>. Procedure: `<absolute path of this skill's directory>/references/fill-procedure.md`,
   > batch mode. Data: `~/job-apply/` (read-only). Resume: `<absolute path of the resume picked for this job>`.

   Tell the user to leave the Claude tab group in Chrome open until the review: closing it loses every filled form.
2. **Ask once.** Merge every subagent's `unknown` questions. Deduplicate by meaning across jobs (one answer for
   "sponsorship" covers all of them); keep company-specific questions per company. Ask in as few batches as
   possible (`AskUserQuestion` with the form's options when there are any), together with every consent the forms
   need (privacy notices, arbitration, acknowledgments). Save each answer to `answers.md`.
3. **Finish filling.** Send each subagent its fact answers with `SendMessage` (it continues in its tab) and wait for
   the updated reports. Subagents never tick consents: set the ones the user accepted yourself, in the subagent's
   tab, by the refs it reported. If a subagent can't be reached, fill the remaining fields yourself in its tab.
   Repeat 2–3 if new pages bring new questions.
4. **Blocked jobs** (CAPTCHA, login, closed posting, unsupported flow): list them with what the user needs to do. Once
   the user says it's handled, continue that job yourself in interactive mode.
5. **Review and submit** all the `ready` jobs together (below).

## Review and submit

1. For each ready job, show: company, role, tab, and a compact table of field → value (abbreviate long text; call
   out anything you drafted, any "decline" choices and the attached resume file — say when it's a tailored one).
2. Ask which to submit (`AskUserQuestion` multi-select of the ready jobs, plus "none"). The user may also ask for
   changes first — make them, then show that job again.
3. For each approved job, switch to its tab, re-check that required fields are still filled, click the final submit
   button, and read the page to confirm success (a thank-you message or confirmation). If a CAPTCHA appears on
   submit, hand it to the user.
4. Update `applications.md` for every job touched: `submitted`, `ready` (user chose not to submit yet — the tab stays
   open), `blocked`, `skipped`, or `failed`, with a short note (add `tailored resume` when one was attached).
5. End with a summary: submitted, waiting, blocked (and what's needed).
