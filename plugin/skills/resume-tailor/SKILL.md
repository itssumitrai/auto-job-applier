---
name: resume-tailor
description: Make a one-off copy of the user's resume tailored to a specific job description, so it passes automated (ATS / AI) screening, without inventing anything. Reads the job posting (URL or pasted text) and the user's resume and profile in ~/job-apply/, asks about any gaps, writes an editable Word file under ~/job-apply/documents/tailored/ for the user to review and edit, then the final ATS-safe PDF when they say it's ready, runs an independent screening check and a fabrication audit, and asks the user to approve it. The original resume is never changed. Use when the user asks to tailor, cater, target or optimize their resume for a job, or when job-apply offers to tailor before applying.
---

# Tailor a resume to one job

Makes a **separate** resume for one job. The original resume and `profile.md` are never changed by this skill.
Data files are described in the `job-profile` skill's `references/formats.md` (section "Tailored resumes").
Rules for what may change and how the file must look: [references/tailoring-rules.md](references/tailoring-rules.md).
Read it before drafting.

## Rules

1. **Keep the header.** Name, headline / role line, location and contact stay exactly as in the original resume.
   Tailoring starts at the summary.
2. **Never fabricate.** Every claim in the tailored resume must be backed by the original resume, `profile.md`, or
   something the user said in this conversation. No new skills, tools, numbers, scope, titles, employers or dates.
   Rewording is allowed only when the source already says the same thing (see the rules file). When unsure, ask.
3. **Ask, don't guess.** If the job asks for something the resume only hints at, or doesn't mention, ask the user
   whether and how they've done it. Use only what they confirm, in their terms.
4. **Independent verification.** Every draft is checked by two subagents that didn't write it: a screener (sees only
   the job description and the rendered file, like an ATS) and an auditor (checks every claim against the sources).
5. **The user approves the final file.** Nothing is marked `approved` or attached to an application until they say so.
6. **Original stays untouched.** Write only inside `~/job-apply/documents/tailored/<slug>/`. New facts the user
   gives may be saved to `profile.md` only with their OK, through the `job-profile` rules (backup first).

## Steps

### 1. Get the job description

- URL: open it in Chrome with Claude in Chrome (`tabs_create_mcp`, `navigate`, `get_page_text`) — most career sites
  render with JavaScript, so a plain fetch often returns nothing. Close the tab afterwards unless `job-apply` is about
  to use it. Pasted text: use it as given.
- Keep company, role, location, and the full text of the description, responsibilities, minimum and preferred
  qualifications. Drop benefits/EEO boilerplate.
- `slug` = `<company>-<role>` in lowercase-kebab, short (e.g. `apple-frontend-architect-ai-experiences`). If the
  folder already exists for the same URL, ask whether to revise it or start over.
- `mkdir -p ~/job-apply/documents/tailored/<slug>` and save the text to `jd.md` there (format in formats.md).

### 2. Read the sources

If only `~/.job-apply/` exists (older versions), move it first (top of formats.md).


Read fresh: the default resume from `profile.md` → `## Documents` (the original file in `documents/`) and
`profile.md` itself. The original resume's wording is the primary source; `profile.md` adds facts the user gave
later. If they disagree (e.g. different dates), ask which is right.

### 3. Match requirements to evidence

List every requirement and keyword from the job (hard skills, tools, frameworks, methods, domain terms, seniority,
education, the job title itself). Mark each **must** (minimum/required) or **nice** (preferred). For each, find the
evidence and grade it:

- **strong** — the sources state it (same thing, maybe other words: "A11y" = accessibility).
- **partial** — related evidence exists but doesn't clearly cover it (e.g. "SvelteKit" vs "server-side rendering").
- **none** — nothing in the sources.

### 4. Ask about gaps

Ask the user about every **must** that is partial or none, and the **nice** ones that are partial or likely true
(the tooling they use daily, the levels they've worked at). Batch the questions (`AskUserQuestion`, up to 4 per call,
multi-select where several can be true; "Other" lets them add specifics). Ask for specifics you would need to write
it honestly: where, what, how big. Also ask about anything you noticed that's ambiguous in the sources.

Record each answer under "User-supplied facts" in `tailoring.md`. Gaps the user can't confirm stay gaps — never cover
them with vague wording that implies experience. At the end, offer once to save the new facts to `profile.md`.

### 5. Draft

Write `resume.md` following [references/tailoring-rules.md](references/tailoring-rules.md): ATS-safe structure,
the job's exact terms wherever the evidence supports them, most relevant bullets first, summary and skills aimed at
this job. Fill `tailoring.md`: requirements table, claims ledger (every changed or added line → its source), and the
changes list.

### 6. Make the editable draft

The user edits a Word file; the PDF is made only when they say it's ready (step 9). From the skill's directory
(`<skill>` below), in `~/job-apply/documents/tailored/<slug>/`:

`pandoc resume.md -f markdown-smart -t docx --reference-doc="<skill>/references/resume-reference.docx" -o "<First>_<Last>_Resume_<Company>.docx"`

The reference file gives the ATS-safe look (Arial, black, one column, real Heading styles). Without pandoc, tell the
user, and have them edit `resume.md` in a text editor instead (same flow, skip the conversions).

For screening, also render a **preview** PDF into a temp folder (`mktemp -d`), not the job folder, using "Render the
PDF" below.

### 7. Verify (independent)

Start both in one message so they run in parallel, with the `Agent` tool:

- `subagent_type: "auto-job-applier:resume-screener"` — prompt: `Screen <abs PDF path> against <abs jd.md path>.`
- `subagent_type: "auto-job-applier:resume-auditor"` — prompt: `Audit <abs resume.md path>. Original resume: <abs path>. Profile: <abs profile.md path>. User-supplied facts: <abs tailoring.md path> (section "User-supplied facts" only).`

If those agent types aren't available, use `general-purpose` with the same prompts plus the content of
`plugin/agents/resume-screener.md` / `resume-auditor.md` as instructions. Don't tell them what you changed or why.

Then:

- **Auditor** — every `UNSUPPORTED`, `OVERSTATED` or `CHANGED` line you wrote gets fixed: back to the source wording,
  or removed, or asked about. Never argue a finding away; if you think it's wrong, ask the user.
- **Screener** — for each missing or weak requirement: if the sources support it, revise the wording or placement;
  if not, it's a real gap: leave it and list it for the user.
- Regenerate the DOCX and preview, and re-run the agent(s) whose input changed. At most 2 revision rounds; then stop
  and report.

Record both final results in `tailoring.md`.

### 8. User review and edits

1. Open the DOCX for the user (`open <docx>` on macOS) and show, briefly:
   - screening score and verdict, must-have coverage (e.g. 6/7), and the real gaps;
   - what changed: summary rewritten, skills reordered/renamed, bullets reordered/reworded (before → after for each
     reworded bullet), anything added from their answers, anything dropped;
   - the audit result (should be clean).
2. Tell them to edit it in Word, Pages or Google Docs and save it back to the same path as `.docx` (Google Docs:
   File → Download → Microsoft Word), keeping the heading styles for the name, sections and job titles. Or they can
   ask you for changes. Then they say it's **ready** (or **discard**).
3. Changes they ask you for: edit `resume.md`, regenerate the DOCX (warn first if the DOCX was edited since you made
   it — read their edits back first, step 9.1, so nothing is lost), and re-verify if claims changed.

### 9. Ready: make the PDF

1. **Find their edits.** Word saves in place, but **Pages saves a new `.pages` file** (usually in `~/Documents`, named
   after the document title) and leaves the `.docx` untouched, and Google Docs downloads to `~/Downloads`. If the
   `.docx` is unchanged since you made it, look for a newer `.pages` / `.docx` in those folders (`find … -mtime -2`)
   and ask the user which one it is if there's more than one. For a `.pages` file, have Pages export it over the job
   folder's `.docx` (leave their document open; don't close or save it):
   `osascript -e 'tell application "Pages" to export (open POSIX file "<pages>") to POSIX file "<docx>" as Microsoft Word'`.
   Then read it back: `pandoc "<docx>" -f docx -t markdown-smart --wrap=none -o resume.edited.md` and diff it against
   `resume.md`.
2. **Structure:** the result must still have `#` name, `##` sections, `###` job titles, `-` bullets. If their edits
   lost that (Pages' export turns bullets into plain paragraphs and the name into body text; a heading typed as bold
   text, a table, a text box), fix only the structure, not the words, and say so. Count the bullets before and after.
   Before replacing `resume.md`, copy the old one to `~/job-apply/history/`.
3. **Their edits** (if any): list them as before → after. They're the user's own statements: add each new or changed
   claim to "User-supplied facts" ("edited in Word"). Ask about edits that conflict with the rest of the resume or
   the profile before checking — e.g. an end date added to the current role (then past tense for its bullets and the
   profile's `End:`?), a date in a different format from the other roles, lowercase tool names, broken grammar —
   offering the fix and the option to keep their text. Offer once to save new facts to `profile.md` (backup first).
   Run both checks again on the edited text. Auditor findings on the user's own edits are **warnings for the user**
   (e.g. a date that no longer matches the original resume): show them and let the user decide; don't silently
   change their words.
4. Replace `resume.md` with the edited text (delete `resume.edited.md`) and render the final PDF into the job folder
   (below). Read it back: text selectable, ≤ 2 pages, nothing cut off.
5. Open the PDF and ask: approve / more changes / discard. On approval set `Status: approved` and
   `Resume: <pdf name>` in `tailoring.md`. Tell them the original resume is unchanged and that `job-apply` will
   attach this PDF for this job's URL. If they edit the DOCX again later, they say "ready" again to re-make the PDF.

### Render the PDF

1. HTML: `pandoc resume.md -f markdown-smart -t html5 -s -H "<skill>/references/resume-style.html" --metadata pagetitle="<Full Name> — Resume" -o resume.html`.
   Without pandoc, write `resume.html` yourself: the same structure as plain semantic HTML (`h1`, `h2`, `h3`, `p`,
   `ul`), with the `<style>` from `resume-style.html` in `<head>`.
2. PDF with headless Chrome (macOS path shown; on Linux `google-chrome` or `chromium`):
   `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="<out>.pdf" "file://<abs path>/resume.html"`.
   No Chrome: ask the user to export the DOCX to PDF from Word/Pages instead.

## Revising or reusing

"Tailor my resume for <URL>" again → revise the existing folder (step 3 onward, keep earlier user answers).
For a similar job at another company, start a new folder; earlier user-supplied facts can be reused only after
saying which ones and getting an OK.
