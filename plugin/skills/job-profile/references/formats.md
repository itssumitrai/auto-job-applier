# File formats in `~/job-apply/`

The folder is visible on purpose (not a dot-folder), so the user can find it in Finder.

**Older versions used `~/.job-apply/`.** The plugin's `scripts/init-data-dir.sh` moves it (run it before reading or
writing); when it prints `moved:`, tell the user and redo "Upload access" below (it replaces the old path).

## Upload access

Claude in Chrome only uploads files from folders Claude Code may read, so resume uploads are refused until
`~/job-apply/documents` is one of them. Grant it once, for every project:

1. Already granted if the environment info lists `~/job-apply/documents` (or a parent) as a working directory, or
   `scripts/grant-upload-access.py --check` prints `already`. Then stop.
2. Ask with `AskUserQuestion`: "Let Claude read `~/job-apply/documents` in every project so it can upload your
   resume? This adds it to `permissions.additionalDirectories` in `~/.claude/settings.json`." Options: "Yes, every
   project" / "This session only" / "No".
3. **Yes:** run the plugin's `scripts/grant-upload-access.py`. It backs up `~/.claude/settings.json`, adds the
   absolute path to `permissions.additionalDirectories` keeping every other key, drops the old `~/.job-apply/documents`
   entry and validates the JSON (`--check` only reports). If the current session still can't read the folder, ask the user to type
   `/add-dir ~/job-apply/documents` once (a slash command, not `! …` in the shell).
4. **This session only:** ask them to type `/add-dir ~/job-apply/documents`, and wait.
5. **No:** continue; uploads will be listed as blocked for the user to do by hand.

Never copy the resume somewhere else to get around this.

`.gitignore` (written by `init-data-dir.sh`, so the folder can be put under git without committing generated or backup files):

```
history/
documents/tailored/*/resume.html
documents/tailored/*/*.pdf
documents/base/resume.html
searches/*/*.json
```

(`init-data-dir.sh` adds lines missing from an existing `.gitignore`.)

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
- Search area: —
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
4. Willing to relocate? Preferred work arrangement (remote / hybrid / on-site)? Area to look for jobs in (blank =
   the commuting area around the City above; `job-search` uses it).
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

## Search area: `search-area.json`

Written by `job-search` from `profile.md` (`Search area`, else the commuting area around `City` when not relocating);
read by `jobs.py --area-def`. Rebuilt when `from` no longer matches the profile. Nothing about any area
is built into the plugin. Words are matched whole, in any case.

```json
{
 "name": "San Francisco Bay Area",
 "from": "City: San Jose · State/Region: California · Country: United States · Willing to relocate: No",
 "names": ["bay area", "silicon valley", "san francisco", "oakland", "san jose", "sunnyvale", "…"],
 "region": ["ca", "california"],
 "names_need_region": ["dublin", "newark", "fremont", "…"],
 "country": ["us", "usa", "united states", "north america", "americas", "nationwide"],
 "region_codes": true,
 "foreign": ["costa rica", "ireland", "canada", "bc", "india", "emea", "…"]
}
```

- `names`: places in the area, and region-wide names, that are safe alone (no well-known place elsewhere has the name).
- `names_need_region`: places that count only next to a `region` word (Dublin, CA vs Dublin, Ireland).
- `country`: words that make "Remote - …" remote in the user's country (`remote-country`); `region_codes: true` also
  counts a two-letter state code ("Remote - TX"), for the US.
- `foreign`: words that mark another country; they win ("San Jose, Costa Rica" is not in the area).

A search for a different area than the profile's writes its own `searches/<folder>/search-area.json`.

## Job searches: `searches/<company>-<YYYY-MM-DD>/`

Written by the `job-search` skill, one folder per company search; read by `job-apply` (URLs) and `resume-tailor`
(job descriptions). Never changed afterwards; a new search makes a new folder. The `linkedin-jobs` skill writes the
same files to `searches/linkedin-<YYYY-MM-DD>/`: there each job in `jobs.json` also has `company` and `listing_url`
(the LinkedIn listing), its `url` is the company's posting (the LinkedIn listing for Easy Apply jobs), and
`results.md` (only when matched) shows `<Role> — <Company>` in the Role column.

| File          | Contents                                                                           |
| ------------- | ---------------------------------------------------------------------------------- |
| `results.md`  | The outcome (below); the file the user and other skills read                       |
| `jds/*.md`    | One job description per read job, in the `jd.md` format above                      |
| `jobs.json`   | Every listed job (`plugin/scripts/jobs.py` format); `area.json` = the ones in area |

`results.md`:

```markdown
# Job search: <Company> — <area name>

- Source: https://careers.example.com/jobs/?team=Engineering
- Searched: 2026-12-09
- Focus: Frontend / full-stack software engineering, staff–principal (13 years); needs H-1B sponsorship
- Filters: job category Engineering; job type Regular (Workday boards; the board's own filters)
- Counts: listed 412 · in area 96 · screened out by title 61 · read 35 · match 6 · possible 5

## Matches

| Role | Location | Must | Why | URL | JD |
| ---- | -------- | ---- | --- | --- | -- |
| Staff Frontend Engineer **new** | Santa Clara, CA | 5/5 | Leads design-system work at scale | https://… | jds/staff-frontend-engineer-123.md |

## Possible

| Role | Location | Must | Gap or doubt | URL | JD |
| ---- | -------- | ---- | ------------ | --- | -- |

## Not a fit

| Role | Reason | URL |
| ---- | ------ | --- |

## Not read

- Screened out by title: 61 (sales 22, hardware 14, …)
- Already applied: 1 (Principal Software Engineer)
- Unread pages: — 
```

`job-apply` given a `results.md` applies to the **Matches** URLs (and **Possible** only if the user picks them).
`resume-tailor` may use the `JD` file for a URL instead of opening the page again.

`job-apply` finds the tailored resume for a job by the `URL:` line (same posting; ignore query strings and
`/apply` suffixes when comparing) and uses it only when `Status: approved`. If the `.docx` is newer than the PDF, the user edited it after approval:
ask whether to re-make the PDF (`resume-tailor`, "ready") or upload the existing PDF.
