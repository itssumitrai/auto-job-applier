---
name: resume-tailor
description: Make a one-off copy of the user's resume tailored to a specific job description, so it passes automated (ATS / AI) screening, without inventing anything. Reads the job posting (URL or pasted text) and the user's resume and profile in ~/job-apply/, asks about any gaps, writes an editable Word file under ~/job-apply/documents/tailored/ for the user to review and edit, then the final ATS-safe PDF when they say it's ready, runs an independent screening check and a fabrication audit, and asks the user to approve it. The original resume is never changed. Use when the user asks to tailor, cater, target or optimize their resume for a job, or when job-apply offers to tailor before applying.
---

# Tailor a resume to one job

Makes a **separate** resume for one job. The original resume and `profile.md` are never changed by this skill.
Data files are described in the `job-profile` skill's `references/formats.md` (section "Tailored resumes").
Rules for what may change and how the file must look: [references/tailoring-rules.md](references/tailoring-rules.md).
Read it before drafting.

**Scripts.** Use the plugin's scripts for every mechanical step; don't retype their commands. `<scripts>` below is
`../../scripts/` from this skill's directory (absolute path when calling). Each prints what it did; a non-zero exit
means stop and tell the user the message.

| Script | Does |
| ------ | ---- |
| `init-data-dir.sh` | creates `~/job-apply/` (moves an old `~/.job-apply/`), folders, `.gitignore` |
| `backup.sh <file> [label]` | copies a file to `history/` before you change it; prints the backup path |
| `resume-docx.sh <md> <docx>` | editable Word draft with the ATS-safe styles |
| `resume-pdf.sh <md> <pdf> "<Full Name>"` | PDF via pandoc + headless Chrome; prints `pages:`; over 2 pages it re-renders tighter (`fit: compact`), still over → exit 5 |
| `find-edits.sh <docx> <resume.md>` | where the user saved edits: draft text differs from `resume.md`, or a newer `.pages`/`.docx` in Documents/Downloads/Desktop |
| `read-edits.sh <docx-or-pages> <out.md> <resume.md>` | reads edits back to Markdown (exports `.pages` via Pages), repairs headings/bullets without changing words, reports bullet-count differences |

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
  to use it. Pasted text: use it as given. If a `job-search` already saved this URL's description
  (`~/job-apply/searches/*/jds/*.md` with the same `URL:`, read in the last two weeks), use that text instead.
- Keep company, role, location, and the full text of the description, responsibilities, minimum and preferred
  qualifications. Drop benefits/EEO boilerplate.
- `slug` = `<company>-<role>` in lowercase-kebab, short (e.g. `apple-frontend-architect-ai-experiences`). If the
  folder already exists for the same URL, ask whether to revise it or start over.
- Run `<scripts>/init-data-dir.sh`, `mkdir -p ~/job-apply/documents/tailored/<slug>`, and save the text to `jd.md`
  there (format in formats.md).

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

The user edits a Word file; the PDF is made only when they say it's ready (step 9). In
`~/job-apply/documents/tailored/<slug>/`:

`<scripts>/resume-docx.sh resume.md "<First>_<Last>_Resume_<Company>.docx"`

Without pandoc (exit 2), tell the user (`brew install pandoc`), or have them edit `resume.md` in a text editor
instead (same flow, skip the conversions).

For screening, also render a **preview** PDF into a temp folder, not the job folder:
`<scripts>/resume-pdf.sh resume.md "$(mktemp -d)/<First>_<Last>_Resume_<Company>.pdf" "<Full Name>"`.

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
- Regenerate the DOCX and preview with the scripts, and re-run the agent(s) whose input changed. At most 2 revision rounds; then stop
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
3. Changes they ask you for: run `find-edits.sh` first; if they've edited, read those back (step 9.1–9.2) so nothing
   is lost. Then edit `resume.md`, regenerate the DOCX, and re-verify if claims changed.

**Inline review** (when `job-hunt` runs this skill, or the user asks to review here): don't open the DOCX. Show
every change in the terminal — the new summary in full, skills before → after, each reworded bullet before → after,
moved / dropped / added bullets, plus the score, real gaps and audit result — then ask (`AskUserQuestion`):
**Approve** / **Change something** (they say what; edit, re-verify if claims changed, show only what changed, ask
again) / **Edit the Word file myself** (open it and continue with point 2) / **Use my default resume instead**
(`Status: discarded`). On **Approve**, run step 9 with the approved text: no edits to find, so skip 9.1–9.3, make the
PDF, read it back, and if it is ≤ 2 pages with nothing cut off set `Status: approved` without asking a second time
(say so). If the PDF needs changes to fit (exit 5), show them and ask again.

### 9. Ready: make the PDF

1. **Find their edits:** `<scripts>/find-edits.sh <docx> resume.md`. Word saves in place (`edited-in-place`);
   **Pages saves a new `.pages` file** (usually in `~/Documents`) and Google Docs downloads to `~/Downloads`
   (`candidate:` lines). Several candidates or none → ask the user which file.
2. **Read them back:** `<scripts>/read-edits.sh "<file>" resume.edited.md resume.md`, then diff against `resume.md`.
   It repairs headings and bullets (Pages' export loses them) without changing words and prints `check:` lines when
   a section's bullet count changed — confirm those with the user. A Pages timeout usually means a dialog is open in
   Pages: ask the user to close it, then retry. Tables or text boxes they added: flatten to the normal structure and
   say so.
3. **Their edits** (if any): list them as before → after. They're the user's own statements: add each new or changed
   claim to "User-supplied facts" ("edited in Word"). Ask about edits that conflict with the rest of the resume or
   the profile before checking — e.g. an end date added to the current role (then past tense for its bullets and the
   profile's `End:`?), a date in a different format from the other roles, lowercase tool names, broken grammar —
   offering the fix and the option to keep their text. Offer once to save new facts to `profile.md` (backup first).
   Run both checks again on the edited text. Auditor findings on the user's own edits are **warnings for the user**
   (e.g. a date that no longer matches the original resume): show them and let the user decide; don't silently
   change their words.
4. `<scripts>/backup.sh resume.md <slug>-resume`, replace `resume.md` with the edited text (delete
   `resume.edited.md`), apply the fixes the user accepted, then make the final PDF in the job folder:
   `<scripts>/resume-pdf.sh resume.md "<First>_<Last>_Resume_<Company>.pdf" "<Full Name>"` (≤ 2 pages; exit 5 means even the compact layout is longer: ask the user what to cut. Read it back
   to check nothing is cut off) and `<scripts>/resume-docx.sh` again so the Word file matches. No Chrome (exit 3):
   ask the user to export the Word file to PDF from Word/Pages.
5. Open the PDF and ask: approve / more changes / discard. On approval set `Status: approved` and
   `Resume: <pdf name>` in `tailoring.md`. Tell them the original resume is unchanged and that `job-apply` will
   attach this PDF for this job's URL. If they edit the DOCX again later, they say "ready" again to re-make the PDF.

## Revising or reusing

"Tailor my resume for <URL>" again → revise the existing folder (step 3 onward, keep earlier user answers).
For a similar job at another company, start a new folder; earlier user-supplied facts can be reused only after
saying which ones and getting an OK.
