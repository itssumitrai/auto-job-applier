# Auto Job Applier plugin

Bundles the `job-apply` skill and the MCP server connection for Claude Code (and other clients that read
`SKILL.md` plugins).

The Hub must be running (`pnpm dev` or `pnpm --filter @aja/server start` from the repo root).

## Claude Code

```sh
export AJA_TOKEN="$(cat "$HOME/Library/Application Support/auto-job-applier/hub-token")"  # macOS path
claude plugin marketplace add /path/to/auto-job-applier
claude plugin install auto-job-applier
```

The web app's **Settings → Connect your AI client** page shows ready-to-paste commands for Claude Code, Claude Desktop,
Codex, Cursor and other MCP clients, including the token.

## Other clients

- MCP-only clients get the same guidance from the `job-apply-guide` prompt and the server instructions.
- Anything else: paste `skills/job-apply/SKILL.md` into the system prompt or `AGENTS.md`.
