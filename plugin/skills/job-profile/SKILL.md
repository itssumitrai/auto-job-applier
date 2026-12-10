---
name: job-profile
description: Set up and maintain the user's job-application profile stored locally in ~/job-apply/ — import a resume (PDF/DOCX), ask the follow-up questions applications need (work authorization, sponsorship, salary, notice period, …), show the profile, edit it on request, and make an updated version of the base resume itself (editable Word draft, then PDF). Use when the user wants to set up for job applications, import or re-import a resume, see or change their profile or saved answers, or when the job-apply skill finds no profile.
---

# Job profile

Everything lives in plain files under `~/job-apply/`. Run `../../scripts/init-data-dir.sh` (from this skill's
directory; the plugin's scripts are described in the `resume-tailor` skill) before reading or writing: it creates
the folder and moves `~/.job-apply/` from older versions. Paths below are relative to `~/job-apply/`.

| File                | What it holds                                                           |
| ------------------- | ----------------------------------------------------------------------- |
| `profile.md`        | Facts about the user: contact, work authorization, preferences, résumé |
| `answers.md`        | Answers to application questions the profile doesn't cover             |
| `documents/`        | The resume (and cover letters) to upload to applications               |
| `documents/tailored/` | Per-job tailored resumes (written by the `resume-tailor` skill)       |
| `documents/base/`   | An updated base resume made on request (editable `.docx` + PDF)       |
| `applications.md`   | Log of applications (written by the `job-apply` skill)                 |
| `search-area.json`  | Places in the user's job-search area (written by `job-search` from the profile) |
| `history/`          | A copy of `profile.md` / `answers.md` taken before every change         |
| `.gitignore`        | Keeps backups and generated files out of git if the user versions it   |

The exact file formats are in [references/formats.md](references/formats.md) — read it before creating or editing a
file, and keep to it: the `job-apply` skill depends on it.

## Rules

1. **Never invent facts.** Copy what the resume says; use what the user tells you. Anything missing stays empty
   (`—`) until the user supplies it. Don't polish, reword or "improve" employers, titles, dates or bullet points.
2. **Read the files fresh** every time you need them; the user may have edited them by hand.
3. **Back up before writing.** Before any change to `profile.md` or `answers.md`, run
   `../../scripts/backup.sh <file>` (it copies to `history/<name>-<YYYYMMDD-HHMMSS>.md`). Every time, first.
4. **Show, then write.** For every change, show the user what will change (a short before → after list) and write
   only what they approve. Small edits the user dictated exactly ("change my phone to …") need no extra confirmation.
5. **Never store sensitive identifiers:** SSN / national ID, date of birth, passport numbers, bank or card details.
   If the user offers them, say they'll be asked for per application instead.
6. **EEO / voluntary self-identification** (gender, race/ethnicity, veteran, disability) is opt-in. Default is
   "Decline to self-identify". Only store real values if the user explicitly chooses to.
7. Ask questions in batches, not one at a time. Use `AskUserQuestion` when it's available (options for multiple
   choice, "Other" for free text); otherwise ask in a single numbered message.

## Set up (no `profile.md` yet)

1. **Get the resume.** Ask for the file path (PDF or DOCX). Accept `~` paths and drag-and-dropped paths (strip
   quotes and escaped spaces).
2. **Store it.** After `init-data-dir.sh`, copy the file into `documents/` keeping
   its name. That copy is what gets uploaded to applications.
3. **Read it.** PDF: read the file directly. DOCX: `textutil -convert txt -stdout "<file>"` on macOS, or
   `pandoc -t plain "<file>"`. If text can't be extracted (e.g. a scanned image), say so and ask for another format.
4. **Extract** into the profile format — contact details, headline, summary, every role with its bullets verbatim,
   education, skills (grouped by the resume's own headings), projects, certifications, languages, links.
   Dates as `YYYY-MM` (or `YYYY` when only the year is given); a role ending "Present" is `Present`.
5. **Show a short summary** (name, contact, N roles with titles and companies, N schools, N skills) and ask the user
   to point out anything wrong. Fix it. Don't print the whole profile back; list only what's missing or unclear.
6. **Ask the follow-up questions** that applications always need and resumes don't contain (see "Common questions"
   in [references/formats.md](references/formats.md)). One or two batches.
7. **Write** `profile.md` (and an empty `answers.md` with its header) and tell the user where it is and that they
   can edit it by hand or just ask you.
8. **Grant upload access** as in "Upload access" in [references/formats.md](references/formats.md): ask once,
   then add `~/job-apply/documents` to the user's Claude Code settings so uploads work in every project.

## Re-import a newer resume

1. Store and read the new file as above; mark it as the default resume in `profile.md`.
2. Compare with the current `profile.md`: list what is new, changed and missing per section. Never drop or overwrite
   anything silently — the user may have edited it on purpose.
3. Apply only what the user approves (backup first).

## Update the base resume

When the user wants their main resume itself updated (new facts, a role ended, skills added), make a new base resume
rather than editing the original file, which is usually a PDF.

1. Ask what goes in: only factual updates, or also general improvements the user has confirmed (e.g. in a
   `resume-tailor` run's "User-supplied facts"), and whether to keep the header as is. Don't aim it at one job.
2. Write `documents/base/resume.md` from the current default resume + `profile.md` + what the user confirmed, in the
   structure and rules of the `resume-tailor` skill's `references/tailoring-rules.md` (header verbatim unless the
   user changes it; never fabricate). Keep the original's wording wherever nothing changed.
3. Make the editable draft, check it, let the user edit, and make the PDF on "ready", exactly as `resume-tailor`
   steps 6–9 do, with these differences: files are `documents/base/<First>_<Last>_Resume.docx` / `.pdf`, there is no
   screener (no job description), and only the auditor runs.
4. On approval: back up `profile.md`, set `Resume (default):` to the new PDF (the old file stays in `documents/`),
   and add any newly confirmed facts to the profile. Future tailoring starts from the new base resume.

## Show the profile

Print a compact overview, or only the section asked for. Mention `~/job-apply/profile.md` so they know where it lives.

## Edit on request

Examples: "add Kubernetes to my skills", "I'm now at Acme as Staff Engineer since March", "change my notice period
to 2 weeks", "forget the answer about relocation", "update the answer for 'why Stripe'".

1. Find the place in `profile.md` or `answers.md`. If the request is ambiguous (two matching roles, two similar
   answers), ask which.
2. Back up, edit in place keeping the format, and confirm in one line what changed.

## Saved answers

`answers.md` grows as `job-apply` asks the user new questions. Here the user can list, correct or delete them:
"show my saved answers", "what did I answer for salary at Stripe?". Keep the format exactly.
