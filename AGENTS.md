# AGENTS.md — auto-job-applier

A Claude Code plugin: skills that keep a local job profile, find the jobs at a company that fit it, tailor the resume
to a job, apply to jobs, and (job-hunt) run all of that for one company, in the user's Chrome through Claude in Chrome. No code to build: the skills are instructions, plus small shell/Python helpers in `plugin/scripts/`. Design and invariants: [`docs/DESIGN.md`](docs/DESIGN.md).

## Layout

```
.claude-plugin/marketplace.json      marketplace (repo root)
plugin/.claude-plugin/plugin.json    plugin manifest (bump version on user-visible changes)
plugin/skills/job-profile/           resume import, profile + answer editing; references/formats.md = file formats
plugin/skills/job-apply/             single + parallel batch apply; references/fill-procedure.md = per-job procedure
plugin/skills/resume-tailor/         per-job resume tailoring; references/tailoring-rules.md = what may change, ATS format
plugin/skills/job-hunt/              one company end to end: job-search → confirm → screen → resume-tailor (inline) → job-apply
plugin/skills/job-search/            one company's jobs in an area that fit the profile; references/browse-careers.md = sites without an API
plugin/skills/linkedin-jobs/         every LinkedIn Jobs listing → its job URL, at a human pace; references/collect.js = in-page collector
plugin/agents/job-filler.md          Sonnet subagent that fills one form in batch mode (never submits)
plugin/agents/resume-screener.md     ATS / AI-screener check of a tailored resume (sees only the JD and the file)
plugin/agents/resume-auditor.md      fabrication check of a tailored resume against the sources
plugin/agents/job-matcher.md         Sonnet subagent that judges ~10 job descriptions against the profile (job-search)
plugin/scripts/                      shared helpers the skills call (data dir, backups, upload access, resume docx/pdf/read-back,
                                     jobs.py: job-board listings and filters, area filter from the profile, jd files)
plugin/assets/                       resume-style.html (PDF look, + -compact when over 2 pages) and resume-reference.docx (Word styles)
tests/test_scripts.sh                tests for plugin/scripts (fixtures in tests/fixtures/; made-up resume and job-board responses)
docs/DESIGN.md                       why it's built this way, invariants, batch flow
```

## Checks

`claude plugin validate . && claude plugin validate plugin`, and `bash tests/test_scripts.sh` (needs pandoc and
Chrome for the docx/pdf tests); CI also runs `shellcheck`.

To try changes locally: `/plugin marketplace add /path/to/this/repo`, `/plugin install auto-job-applier@auto-job-applier`,
then `/reload-plugins` after edits.

## Rules for changes

- `references/formats.md` is the contract between the skills. Change every skill that uses it when it changes, and keep old
  files readable (users' `~/job-apply/` already exists).
- Keep the invariants in `docs/DESIGN.md`: never fabricate (tailoring included), explicit yes per submit, no CAPTCHA/login bypass, no
  sensitive identifiers stored, back up before writing.
- Skill text: imperative, specific, short. Put long procedures in `references/` and link them.
- Mechanical steps (file moves, backups, conversions, settings edits) go in `plugin/scripts/` with a test, not as
  commands retyped in skill text. Scripts print what they did and exit non-zero with a message the skill can relay.
- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`), scoped by skill when useful, e.g.
  `fix(job-apply): handle Workday account step`.
