# AGENTS.md — auto-job-applier

A Claude Code plugin: two skills that keep a local job profile and apply to jobs in the user's Chrome through Claude
in Chrome. No code to build. Design and invariants: [`docs/DESIGN.md`](docs/DESIGN.md).

## Layout

```
.claude-plugin/marketplace.json      marketplace (repo root)
plugin/.claude-plugin/plugin.json    plugin manifest (bump version on user-visible changes)
plugin/skills/job-profile/           resume import, profile + answer editing; references/formats.md = file formats
plugin/skills/job-apply/             single + parallel batch apply; references/fill-procedure.md = per-job procedure
plugin/agents/job-filler.md          Sonnet subagent that fills one form in batch mode (never submits)
docs/DESIGN.md                       why it's built this way, invariants, batch flow
```

## Checks

`claude plugin validate . && claude plugin validate plugin` (CI runs the same).

To try changes locally: `/plugin marketplace add /path/to/this/repo`, `/plugin install auto-job-applier@auto-job-applier`,
then `/reload-plugins` after edits.

## Rules for changes

- `references/formats.md` is the contract between the two skills. Change both skills when it changes, and keep old
  files readable (users' `~/.job-apply/` already exists).
- Keep the invariants in `docs/DESIGN.md`: never fabricate, explicit yes per submit, no CAPTCHA/login bypass, no
  sensitive identifiers stored, back up before writing.
- Skill text: imperative, specific, short. Put long procedures in `references/` and link them.
- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`), scoped by skill when useful, e.g.
  `fix(job-apply): handle Workday account step`.
