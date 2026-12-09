# File formats in `~/job-apply/`

The folder is visible on purpose (not a dot-folder), so the user can find it in Finder.

**Older versions used `~/.job-apply/`.** Before reading or writing, if `~/job-apply/` doesn't exist but
`~/.job-apply/` does, tell the user and move it: `mv ~/.job-apply ~/job-apply`, then redo "Upload access" below (it replaces the old path).

## Upload access

Claude in Chrome only uploads files from folders Claude Code may read, so resume uploads are refused until
`~/job-apply/documents` is one of them. Grant it once, for every project:

1. Already granted if the environment info lists `~/job-apply/documents` (or a parent) as a working directory, or
   `~/.claude/settings.json` has it under `permissions.additionalDirectories`. Then stop.
2. Ask with `AskUserQuestion`: "Let Claude read `~/job-apply/documents` in every project so it can upload your
   resume? This adds it to `permissions.additionalDirectories` in `~/.claude/settings.json`." Options: "Yes, every
   project" / "This session only" / "No".
3. **Yes:** read `~/.claude/settings.json` (create `{}` if missing), copy it to
   `~/.claude/settings.json.bak-<YYYYMMDD-HHMMSS>`, then add the absolute path (e.g. `/Users/jane/job-apply/documents`)
   to `permissions.additionalDirectories` with a JSON-aware edit (e.g. `python3 -c` with `json`), keeping every other
   key and entry. Remove any entry for the old `~/.job-apply/documents`. Validate the JSON after writing. Change
   nothing else in the file. If the current session still can't read the folder, ask the user to type
   `/add-dir ~/job-apply/documents` once (a slash command, not `! …` in the shell).
4. **This session only:** ask them to type `/add-dir ~/job-apply/documents`, and wait.
5. **No:** continue; uploads will be listed as blocked for the user to do by hand.

Never copy the resume somewhere else to get around this.

`.gitignore` (written at set-up, so the folder can be put under git without committing generated or backup files):

```
history/
documents/tailored/*/resume.html
documents/tailored/*/*.pdf
documents/base/resume.html
```

(The tailored `.docx` is the user's editable copy, so it isn't ignored.)

Plain Markdown so the user can read and edit it. Keep headings and field names exactly as below; both skills rely on
them. Empty values are written as `—`.

## `profile.md`

```markdown
# Job profile

<!-- Managed by the job-profile skill. Edit freely; keep the headings and "Field: value" lines. -->

## Contact

- First name: Jane
- Middle name: —
- Last name: Doe
- Preferred name: —
- Email: jane@example.com
- Phone: +1 555 010 0000
- City: San Jose
- State/Region: California
- Country: United States
- Postal code: —
- Address: —
- LinkedIn: https://www.linkedin.com/in/janedoe
- GitHub: —
- Website: —
- Pronouns: —

## Work authorization

- Authorized to work in: United States
- Needs visa sponsorship now or in future: No
- Current visa / status: —
- Security clearance: —

## Preferences

- Desired salary: —
- Salary currency/period: USD / year
- Notice period: 2 weeks
- Earliest start date: —
- Willing to relocate: No
- Work arrangement: Remote, Hybrid
- Willing to travel: —
- How did you hear about us (default): —

## Documents

- Resume (default): documents/Resume_Jane.pdf
- Cover letter: —

## Headline

Senior Software Engineer

## Summary

Text copied from the resume.

## Experience

### Senior Software Engineer — Acme Corp

- Location: San Jose, CA
- Start: 2021-03
- End: Present

- Bullet copied verbatim.
- Another bullet.

### Software Engineer — Example Inc

- Location: Remote
- Start: 2018-06
- End: 2021-02

- Bullet.

## Education

### B.S. Computer Science — State University

- Start: 2010
- End: 2014
- GPA: —

## Skills

- Languages: TypeScript, Python, Go
- Frameworks: React, Node.js
- Other: Kubernetes, AWS

## Projects

### Project name

- URL: —

- Bullet.

## Certifications

- AWS Solutions Architect — Amazon — 2022

## Languages

- English — Native

## Self-identification (EEO)

- Share EEO answers: No  <!-- "No" means always choose "Decline to self-identify" -->
- Gender: —
- Race/Ethnicity: —
- Hispanic/Latino: —
- Veteran status: —
- Disability status: —
```

Totals that forms ask for (years of experience, current employer, current title) are derived from Experience at
apply time — don't store them separately.

## `answers.md`

One `###` block per question. `Scope` is `global` (true everywhere) or `company: <Name>` (only for that employer).

```markdown
# Saved answers

<!-- Answers to application questions. Written by job-apply when the user answers something new. -->

### Are you willing to work from our office 3 days a week?

- Answer: Yes
- Scope: global
- Saved: 2026-12-08

### Why do you want to work at Stripe?

- Answer: I've built on Stripe's APIs for six years and …
- Scope: company: Stripe
- Saved: 2026-12-08
```

Match questions by meaning, not wording: "Will you now or in the future require sponsorship?" and "Do you need a
visa to work here?" are the same question. When in doubt whether a saved answer fits, ask.

## `applications.md`

```markdown
# Applications

| Date       | Company | Role                    | Status    | URL                          | Notes            |
| ---------- | ------- | ----------------------- | --------- | ---------------------------- | ---------------- |
| 2026-12-08 | Stripe  | Staff Frontend Engineer | submitted | https://boards.greenhouse.io/… |                  |
| 2026-12-08 | Acme    | Senior Engineer         | blocked   | https://…                    | CAPTCHA          |
```

Status is one of `submitted`, `ready` (filled, not submitted), `blocked`, `skipped`, `failed`. Update the row for a
URL instead of adding a second one.

## Common questions (ask during set up)

Ask what the resume didn't answer:

1. Countries you're authorized to work in; whether you need sponsorship now or in the future.
2. Desired salary (or "prefer not to say" → leave `—`, ask per application) and currency.
3. Notice period / earliest start date.
4. Willing to relocate? Preferred work arrangement (remote / hybrid / on-site)?
5. Anything missing from Contact that forms ask for (postal code, preferred name, pronouns), all optional.
6. EEO: share answers on voluntary self-identification forms, or always decline? Only if they choose to share, ask
   the individual questions.

## Base resume: `documents/base/`

Written by `job-profile` ("Update the base resume"): `resume.md`, `<First>_<Last>_Resume.docx` (editable) and, once
the user says ready, `<First>_<Last>_Resume.pdf`, which `profile.md` → `Resume (default)` then points to. Earlier
resumes stay in `documents/`.

## Tailored resumes: `documents/tailored/<slug>/`

Written by the `resume-tailor` skill, one folder per job; read by `job-apply`. The original resume in `documents/`
is never changed. `<slug>` is `<company>-<role>` in lowercase-kebab.

| File                                   | Contents                                                          |
| -------------------------------------- | ----------------------------------------------------------------- |
| `tailoring.md`                         | Job, status and the record of how the resume was made (below)     |
| `jd.md`                                | The job description text as read from the posting                 |
| `<First>_<Last>_Resume_<Company>.docx` | The editable draft: the user edits this in Word / Pages / Docs    |
| `resume.md`                            | Text of the resume; read back from the `.docx` when it's ready    |
| `resume.html`                          | Rendered from `resume.md` for the PDF                             |
| `<First>_<Last>_Resume_<Company>.pdf`  | The file that gets uploaded; made only once the user says ready   |

`jd.md`:

```markdown
# <Role> — <Company>

- URL: https://…
- Location: Sunnyvale, California, United States
- Read: 2026-12-08

<description, responsibilities, minimum and preferred qualifications, verbatim>
```

`tailoring.md`:

```markdown
# Tailored resume: <Role> — <Company>

- URL: https://…
- Status: draft          <!-- draft | approved | discarded; job-apply only uses approved -->
- Resume: Jane_Doe_Resume_Acme.pdf
- Based on: documents/Resume_Jane.pdf
- Updated: 2026-12-08

## User-supplied facts

- 2026-12-08: Uses Claude Code daily for feature work and code review (user)

## Requirements

| Requirement | Must/Nice | Evidence | Where in resume |
| ----------- | --------- | -------- | --------------- |

## Claims ledger

| Tailored line | Source | Change |
| ------------- | ------ | ------ |

## Changes

- Summary rewritten for …

## Verification

- Screener: 82/100 advance — must 6/7 — gaps: GraphQL
- Auditor: clean (48 claims)
```

`job-apply` finds the tailored resume for a job by the `URL:` line (same posting; ignore query strings and
`/apply` suffixes when comparing) and uses it only when `Status: approved`. If the `.docx` is newer than the PDF, the user edited it after approval:
ask whether to re-make the PDF (`resume-tailor`, "ready") or upload the existing PDF.
