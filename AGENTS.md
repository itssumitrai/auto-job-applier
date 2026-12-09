# AGENTS.md — auto-job-applier

A Claude Code plugin: three skills that keep a local job profile, tailor the resume to a job, and apply to jobs in the user's Chrome through Claude
in Chrome. No code to build: the skills are instructions, plus small shell/Python helpers in `plugin/scripts/`. Design and invariants: [`docs/DESIGN.md`](docs/DESIGN.md).

## Layout

```
.claude-plugin/marketplace.json      marketplace (repo root)
plugin/.claude-plugin/plugin.json    plugin manifest (bump version on user-visible changes)
plugin/skills/job-profile/           resume import, profile + answer editing; references/formats.md = file formats
plugin/skills/job-apply/             single + parallel batch apply; references/fill-procedure.md = per-job procedure
plugin/skills/resume-tailor/         per-job resume tailoring; references/tailoring-rules.md = what may change, ATS format
plugin/agents/job-filler.md          Sonnet subagent that fills one form in batch mode (never submits)
plugin/agents/resume-screener.md     ATS / AI-screener check of a tailored resume (sees only the JD and the file)
plugin/agents/resume-auditor.md      fabrication check of a tailored resume against the sources
plugin/scripts/                      shared helpers the skills call (data dir, backups, upload access, resume docx/pdf/read-back)
plugin/assets/                       resume-style.html (PDF look, + -compact when over 2 pages) and resume-reference.docx (Word styles)
tests/test_scripts.sh                tests for plugin/scripts (fixtures in tests/fixtures/; uses a made-up resume)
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
