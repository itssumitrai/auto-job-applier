---
name: job-hunt
description: End to end for one company — find the jobs there that fit the user (job-search), confirm the choice and anything unclear in the job descriptions with the user, check whether the current resume would pass each job's screening and tailor it where that's needed (resume-tailor, every change reviewed inline), then apply to each job with the resume chosen for it (job-apply, explicit yes per submit). Use when the user wants to apply to the matching jobs at a company in one go, e.g. "apply to the jobs at ServiceNow that fit me" or "run a job hunt for Stripe".
---

# Job hunt: one company, end to end

Runs the other skills in order; each keeps its own rules (never fabricate, explicit yes per submit, no CAPTCHA or
login workarounds, original resume untouched). This skill adds the hand-offs and the points where the user decides.

**The user decides everything that isn't a fact in their files.** Which jobs, anything unclear in a job description,
whether to tailor, every resume change, every submit. Ask in the terminal with `AskUserQuestion` (≤ 4 questions per
call, ≤ 4 options each; "Other" is always there), batched across jobs. Never assume a yes from an earlier job.

## 1. Find the jobs

A `job-search` folder for this company from the last 7 days (`~/job-apply/searches/<company>-*/results.md`) → ask:
reuse it, or search again. Otherwise run the `job-search` skill for the company (and the URL or filters the user
gave). Its report ends the step; don't ask its "next step" question.

## 2. Choose the jobs

Show the **Matches** and **Possible** tables from `results.md` (role, location, must-haves met, why / gap). Ask which
to go ahead with: every match is pre-recommended; possible ones only if the user picks them. More than 4 jobs: one
multi-select question per group of 4 (matches first), in one call. "None" ends the hunt.

Drop jobs already `submitted` in `applications.md` (say so).

## 3. Confirm what's unclear in the job descriptions

Read each chosen job's `jd.md` (the `JD` column). List, per job, what the user should decide before applying, and
ask, batched:

- conditions: on-site days or a location they haven't agreed to, travel %, shift / on-call, relocation;
- eligibility wording that may not fit the profile: sponsorship, citizenship, clearance, a degree, a minimum number
  of years in something specific;
- requirements the profile doesn't clearly show (the matcher's gaps) — "have you done X?" (answers are facts:
  record them for tailoring as user-supplied facts, and offer once at the end to save them to `profile.md` via
  `job-profile` rules);
- anything else that would change whether they want it (level, team, a product they may not want to work on).

A "no, skip it" drops the job. Nothing unclear for a job → say so in one line.

## 4. Decide where the resume needs tailoring

The default resume is `profile.md` → `Resume (default)`. For each job, screen it as an employer would: start
`resume-screener` subagents (`subagent_type: "auto-job-applier:resume-screener"`; else `general-purpose` with the
content of `plugin/agents/resume-screener.md`), prompt `Screen <abs default resume PDF> against <abs jd.md>.`, all in
one message (≤ 4 at a time).

Tailoring is **needed** when any of:

- verdict is not `advance` (score < 75);
- a **must** is `listed`, `weak` or `missing` but the sources (resume, profile, step 3 answers) support it — wording
  or placement would fix it;
- a `MISSING KEYWORD` is something the user has really done (same thing, other words).

**Not needed** when it advances and the only fixes are cosmetic. Gaps the sources don't support are real gaps:
tailoring can't fix them, and they don't count.

Show one table: job · score · verdict · musts met · recommendation (tailor / default resume) · the reason in a few
words. Ask which to tailor (multi-select, recommended ones named first). The user may tailor any job.

## 5. Tailor, reviewed inline

For each job to tailor, run the `resume-tailor` skill with the job's saved `jd.md` (it reuses search descriptions)
in **inline review** (its step 8): the user reviews and approves the changes here in the terminal; the Word file is
there if they'd rather edit it.

- Ask gap questions for all the jobs together first (resume-tailor step 4, merged across jobs: one answer covers
  every job it applies to). Step 3 answers count; don't ask them again.
- Then draft, verify and review one job at a time. Nothing is attached until the user has approved that job's
  resume.
- The user may stop tailoring a job and use the default resume instead: note it.

## 6. Apply

Run the `job-apply` skill with the remaining job URLs (batch mode for 2 or more). Each job's resume: its approved
tailored PDF, or the default resume for jobs not tailored. Tailoring was already decided: tell `job-apply` not to
offer it again. Submits follow `job-apply`'s review: an explicit yes per job.

## 7. Wrap up

One table: role · resume used (tailored file name or default) · status (`submitted`, `ready`, `blocked` + what's
needed, `skipped` + why). Add `job-hunt: <company>` to each touched row's notes in `applications.md` (job-apply
writes the rows). Mention any open tabs left for the user and the facts offered for `profile.md`.
