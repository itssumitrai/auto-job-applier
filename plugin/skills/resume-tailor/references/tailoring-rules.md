# Tailoring rules

## What may change

| Allowed                                                                                       | Example                                                                                         |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Reorder sections, skills, and bullets within a role (most relevant first)                     | Accessibility bullet moved to the top for an a11y-heavy job                                     |
| Use the job's term for the **same** thing the source states                                  | "A11y" → "accessibility (WCAG 2.1)"; "websocket" → "real-time data streaming over WebSockets"   |
| Add the full form next to an acronym, or the acronym next to a full form                     | "Content Security Policy (CSP)"                                                                 |
| Split a bullet, or merge two, keeping every fact                                              | —                                                                                               |
| Tighten wording, fix grammar, lead with the outcome the source states                         | "Drove 50% reduction in bundle size …" moved to the start of the bullet                         |
| Rewrite the summary from facts in the sources                                                 | Lead with the focus areas this job cares about                                                  |
| Regroup or rename skill categories; drop skills irrelevant to this job                        | "AI-Assisted Engineering" category built from listed AI tools                                   |
| Add facts the user confirmed in this conversation, in their terms                             | A side project the user named, with what they said it does                                      |
| Drop or shorten old, irrelevant bullets to keep to 2 pages                                    | —                                                                                               |

## What must not change

- **The header (front section), word for word:** name, headline / current role line, location, phone, email and any
  links exactly as the original resume shows them. Don't retarget the headline to the job title ("Frontend
  Architect"), don't add links or details the original header doesn't have, don't drop any. Only its layout may
  become single-column lines (below). The summary keeps the original's self-description too ("Strategic Technical
  Leader" stays that, not the job's title).
- **Facts:** employers, job titles as held, dates, locations, degrees, schools, grades, numbers and percentages.
  Job titles stay exactly as in the source (they're checked in background checks).
- **No new skills, tools, languages, frameworks or certifications** unless the user confirmed them.
- **No inflated scope or ownership:** "contributed" doesn't become "led", "a team" doesn't become "the org", one
  product doesn't become "multiple", "used" doesn't become "expert". Don't add a metric, scale or audience that the
  source doesn't state.
- **No implied experience:** don't place a job keyword where it suggests something the user hasn't done ("familiar
  with GraphQL", "exposure to LLMs") unless they confirmed exactly that level.
- **No hidden text**, white-on-white keywords, or keyword lists pasted from the job. ATS and recruiters detect them,
  and they're deceptive.

When a keyword can only be added by stretching a fact, leave it out and report it as a gap.

## Claims ledger

In `tailoring.md`, one row per line that differs from the original (summary sentences, skills lines,
every reworded/added bullet):

| Tailored line (short) | Source | Change |
| --------------------- | ------ | ------ |
| Led design system… adopted across Yahoo Finance, Money and Engadget | Resume: Principal role, bullets 1–2 | merged |

Source is `Resume: <role/section, bullet n>`, `Profile: <section>`, or `User: <date> "<their words>"`.

## ATS-safe format

ATS software extracts text, splits it into sections by heading, and matches keywords; AI screeners read the same
extracted text. So:

- **One column**, top to bottom. No tables, text boxes, columns, icons, images, charts, skill bars, or headers/footers
  (contact info in headers/footers is often dropped). Plain `-` bullets.
- **Standard headings, exactly:** `Summary`, `Skills`, `Experience`, `Projects` (only if any), `Education`,
  `Certifications` (only if any).
- **Header** in the body, not in a page header: the original resume's header lines, verbatim, in its order.
- **Each role:** title line (`### <Title as held>`), then `**<Employer>** · <Location> · <Mon YYYY> – <Mon YYYY | Present>`,
  then bullets. Same date format everywhere.
- **Keywords:** use the job's exact phrase for every skill the user has (if the job says "TypeScript" and the resume
  says "TS", write "TypeScript"). Put the most important ones in the summary, the skills section, **and** in a bullet
  that shows them used — ATS and AI screeners weight skills shown in experience over bare lists. Use each acronym in
  its full form once.
- **Length:** 1 page under ~8 years of experience, at most 2 otherwise. Bullets one to two lines, starting with a
  verb.
- **File:** text-based PDF (selectable text), named `<First>_<Last>_Resume_<Company>.pdf`; standard fonts.

## `resume.md` shape

```markdown
# Jane Doe

**Senior Software Engineer** at Acme Corp

San Jose, CA · +1 555 010 0000 · jane@example.com

## Summary

Two to four sentences: years of experience, focus areas in the job's words, one or two strongest results.

## Skills

- **Frontend:** TypeScript, React, …
- **Accessibility & Quality:** WCAG 2.1, …

## Experience

### Senior Software Engineer

**Acme Corp** · San Jose, CA · Mar 2021 – Present

- Bullet.

## Education

- **B.S. Computer Science** · State University
```

The header lines are copied from the original resume (here: headline line, then location and contact on one line,
in the original's order); bold only where the original is bold.
