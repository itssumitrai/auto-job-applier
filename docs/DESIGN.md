# Design

## Decision (2026-12-08): two skills instead of an app

v0.1 was a local Hub (REST + MCP + WebSocket), a web app, a custom MV3 extension, an LLM provider layer, a scanner
and seven packages. Using it meant running dev servers, pairing an extension, copying a token into the MCP client
and, for resume import without an API key, a multi-step MCP round trip.

What the user actually needs is: import a resume once, keep the facts somewhere editable, and have the assistant
fill applications in the browser and ask about anything it doesn't know. Claude Code already provides the LLM,
the terminal for questions, file access for storage, subagents for parallel work, and (with Claude in Chrome) a
browser that has the user's own sign-ins. So v0.2 is just instructions:

| v0.1                                | v0.2                                                      |
| ----------------------------------- | --------------------------------------------------------- |
| SQLite + Drizzle, change_log        | Markdown files in `~/job-apply/`, backups in `history/` |
| LLM provider layer / API keys       | The Claude Code session itself                            |
| Web app (profile, inbox, settings)  | Conversation; files are hand-editable                     |
| Custom extension + WS bridge        | Claude in Chrome                                          |
| Queue / unattended inbox            | Batch apply with subagents; questions asked once          |
| Scanner (Greenhouse/Lever/Ashby)    | Dropped — the user brings links                           |

Kept from v0.1: the resume extraction rules, the form-option matching rules (yes/no, decline, countries), ATS
quirks (comboboxes, yes/no buttons, upload groups), and the invariants below.

Trade-offs accepted: Claude Code only (not LLM-agnostic); no automated tests of form filling; no job discovery (until
`job-search`, below, for one company at a time).

## Invariants

1. **Never fabricate.** Values come from `~/job-apply/` or from the user.
2. **Every submit needs the user's explicit yes for that job** in the conversation. Subagents never submit.
3. **No CAPTCHA, bot-check or login bypass.** Hand off to the user.
4. **Sensitive identifiers are never stored**; EEO answers are opt-in.
5. **Every profile/answer change is backed up** to `history/` before writing.
6. **Tailored resumes never replace the original** and are attached only after the user approves them.

## Batch flow

```
main agent ── parse links, dedupe, check applications.md
   ├─ ask the usual questions missing from answers.md, once
   ├─ job-filler subagent per job on Sonnet (≤4 at once): open tab, fill known fields, return a short report
   │    (no questions, no writes, no consents)
   ├─ merge unknown questions across jobs → ask user once → save to answers.md
   ├─ SendMessage answers to each subagent → it finishes its tab
   └─ one review list → user picks which to submit → main agent submits and logs
```

Subagents only read the data files; the main agent is the only writer, so there are no concurrent writes.

**Models.** Form filling is most of the tokens, so it runs on Sonnet: the plugin ships `agents/job-filler.md`
(`model: sonnet`, browser and Read tools only), and the skill also passes `model: "sonnet"` on each Agent call. The
main session keeps the user's model for merging questions, consents and submits. Haiku isn't used: custom dropdowns,
multi-step portals and the never-fabricate rule need more judgement than it reliably gives, and a wrong answer on a
submitted application costs more than the tokens saved.

## Visible data folder (2026-12-09)

The data folder moved from `~/.job-apply/` to `~/job-apply/` so users can find their resumes and tailored PDFs in
Finder. Skills move an existing `~/.job-apply/` on first use. A `.gitignore` there keeps backups and generated files
out of git for users who version the folder.

## Resume tailoring (2026-12-08)

`resume-tailor` writes a separate resume per job under `documents/tailored/<slug>/` so it can be uploaded with the
same upload-access grant. The aim is to pass ATS keyword filters and AI screeners **honestly**: use the job's own terms
for what the user has really done, put the relevant evidence first, keep the file single-column and parseable.

- **Sources only.** Original resume + `profile.md` + facts the user confirms when asked about gaps. A claims ledger
  in `tailoring.md` maps each changed line to its source.
- **Two independent checks**, each a subagent that didn't write the draft: `resume-screener` sees only the JD and the
  rendered PDF (what an employer's system sees) and scores it; `resume-auditor` sees only the sources and the draft
  and flags anything unsupported, overstated or changed. Screener gaps are fixed only by rewording supported facts;
  auditor findings are always fixed or taken to the user. At most two revision rounds.
- **Editing, then PDF.** The draft is a Word file (pandoc + a styled `resume-reference.docx`) the user edits in
  Word, Pages or Google Docs. On "ready" it's read back to Markdown (the round trip is lossless for this structure),
  the user's edits are re-checked (auditor findings on their own edits are warnings, not reverts), and only then is
  the PDF made: Markdown → HTML → headless Chrome, which every Claude in Chrome user already has. No Python packages.
- **job-apply** attaches the approved tailored PDF for a matching URL and offers to tailor when none exists.

Next: have `job-apply` read the posting's description while opening the form and suggest tailoring by default when
the screener score of the original resume against it is low.

## Scripts (2026-12-09)

Repeated mechanical steps moved from skill text into `plugin/scripts/`, shared by all three skills: creating and
migrating the data folder, backups, granting upload access, making the Word draft and the PDF, and finding and
reading back the user's edits (including Pages, which saves a separate `.pages` file and loses bullets on export).
Retyped commands drifted between skills and were easy to get subtly wrong (a backup skipped, a Pages export to a
folder its sandbox can't write). The scripts are covered by `tests/test_scripts.sh` in CI, with a made-up resume as
the fixture. Judgement stays in the skills: what to change, what to ask, how to read the checks.

## Job search for one company (2026-12-09)

`job-search` brings back a narrow part of the old scanner: the user names one company, and the skill finds the open
jobs there that fit the profile, in the profile's search area. It is run on request, in the session, not a background
crawler, and it never applies: its output (`searches/<company>-<date>/results.md` + one `jd.md` per job) is input for
`job-apply` and `resume-tailor`.

- **Listing is mechanical** (`scripts/jobs.py`): public JSON listings of Greenhouse, Lever, Ashby, Workday and
  SmartRecruiters, all pages, standard library only. Location classes (area / remote-country / remote / other /
  unknown) are rules with tests.
- **The profile decides the area and the filters; nothing is built in.** The area comes from `profile.md` (`Search
  area`, else the commuting area around `City` when not relocating) as `search-area.json`: place names, the ones that
  need a region word (Dublin, CA vs Dublin, Ireland), the country's words for remote, and foreign markers, which win
  ("San Jose, Costa Rica"). The model writes it once from what it knows and the user sees it; the script only
  matches words. Remote roles count only when `Work arrangement` includes Remote.
- **Workday boards are narrowed by their own filters** before anything is listed: job category and type chosen from
  the search focus (`facets`, then `fetch --facet`), and the board's location filter set to the area (one search for
  its in-area locations, one for remote). NVIDIA: 2000+ listings, 2 h → about a minute. A search still over Workday's
  2000-per-search cap is split per location; a cut-off listing prints a warning.
- **Other careers sites go through the user's Chrome**, as a normal visit: the site's own filters and pagination,
  reading result pages and the posting's schema.org `JobPosting` data from inside the tab. Sites that refuse scripted
  clients are not retried from the shell with browser-like headers.
- **Matching is judgement**: titles are screened by the main agent (drop only what clearly can't fit), then Sonnet
  `job-matcher` subagents (≤10 jobs each, ≤4 at once) grade must-haves, level and blockers (e.g. "no sponsorship"
  when the profile needs it) from the profile only. Subagents write only job descriptions into the search folder.

## LinkedIn job listings (2027-01-01)

`linkedin-jobs` reads LinkedIn Jobs (the user's "jobs based on your preferences", or a search they give) in their own
signed-in Chrome and turns each listing into the job's own URL, so the rest of the pipeline works on company sites.

- **Human pace, in the page.** `references/collect.js` runs inside the one LinkedIn tab: it reads each results page's
  job cards, loads each job's page (same-origin) for `offsiteApplyUrl` — the company's posting behind "Apply" — or
  `isOnsiteApply` (Easy Apply), waits 6–12 s per results page and 5–10 s per job, then clicks "Next". It runs in the
  background because `javascript_tool` calls time out at ~45 s; progress lives in `window.__li` and local storage,
  so a stopped run resumes.
- **LinkedIn's terms forbid automated access**, and the account at risk is the user's: the user asked for it at this
  pace. No parallel tabs or subagents on LinkedIn, nothing on the account is changed, and any sign-in wall,
  checkpoint or 429 stops the run (same rule as everywhere: no CAPTCHA/login bypass).
- **Output is a normal search folder** (`jobs.py import` with a company and listing URL per row), so `job-search`'s
  area filter, title screen and matcher run on it unchanged; the matcher reads company pages, not LinkedIn.

## Job hunt: one company end to end (2026-12-09)

`job-hunt` chains the skills without new machinery: `job-search` → the user picks jobs and answers what's unclear in
the descriptions → `resume-screener` on the **default** resume per job decides where tailoring is needed (not
`advance`, or a must / keyword the sources support is missing from the wording; unsupported gaps don't count, since
tailoring can't honestly fix them) → `resume-tailor` in **inline review** (changes shown and approved in the terminal;
an inline approval of the exact text also approves the PDF made from it, so the user isn't asked twice) →
`job-apply` with the chosen resume per job. Every decision that isn't a fact in the user's files is asked, batched
across jobs; the per-job submit yes is unchanged.
