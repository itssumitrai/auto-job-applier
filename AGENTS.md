# AGENTS.md — auto-job-applier

Instructions for AI coding agents working in this repository. The full design lives in
[`docs/PLAN.md`](docs/PLAN.md); read it before making architectural changes.

## What this is

A local-first, single-user system that helps an LLM apply to jobs on the user's behalf:

- **Hub** (`apps/server`) — one long-running local Node process: REST API, MCP server (`/mcp`), extension
  WebSocket bridge (`/ws/ext`), and scanner scheduler. Binds `127.0.0.1:4319` only.
- **Web UI** (`apps/web`) — resume upload, profile/answer-bank editing, job queue, pending questions, settings.
- **Extension** (`apps/extension`) — Chrome-only MV3 (WXT); reads and fills job forms on behalf of the MCP tools.
- **LLM layer** (`packages/llm`) — provider-agnostic client for the LLM the user connects (cloud or local).
- **Scanner** (`packages/scanner`) — discovers jobs, resolves apply URLs, scores, and queues them.
- **Skill + plugin** (`plugin/`) — the `job-apply` skill and MCP config for Claude Code.

## Repository layout

```
apps/        server, web, extension, mcp-stdio
packages/    core, llm, resume-parser, form-engine, ats-adapters, scanner, protocol
plugin/      .claude-plugin/plugin.json, .mcp.json, skills/job-apply/SKILL.md (marketplace: .claude-plugin/)
fixtures/    saved ATS form HTML for e2e tests
docs/        PLAN.md, adr/
```

## Commands

Package manager is **pnpm** (workspaces + Turborepo). Run from the repo root.

| Task                      | Command                               |
| ------------------------- | ------------------------------------- |
| Install                   | `pnpm install`                        |
| Dev (Hub + web + ext)     | `pnpm dev`                            |
| Build                     | `pnpm build`                          |
| Test (unit + integration) | `pnpm test`                           |
| E2E (Playwright)          | `pnpm test:e2e`                       |
| Lint + format check       | `pnpm lint`                           |
| Typecheck                 | `pnpm typecheck`                      |
| New DB migration          | `pnpm --filter @aja/core db:generate` |
| Single package            | `pnpm --filter @aja/<name> <script>`  |
| MCP stdio proxy           | `node apps/mcp-stdio/bin/aja-mcp.js`  |

Run `pnpm lint && pnpm typecheck && pnpm test` before declaring a change done.

## Code standards

- TypeScript `strict`, ESM only, Node 24. No `any` without a comment explaining why.
- **Zod schemas in `packages/core` are the single source of truth** for DB types, REST payloads, MCP tool
  input/output, and extension protocol messages. Don't hand-write duplicate types.
- `async/await`, not raw promise chains, at the edges (HTTP, MCP, network). `@aja/core` services are synchronous
  because `better-sqlite3` and its Drizzle transactions are (see `docs/adr/002-sqlite-drizzle.md`).
- Every core write takes a `WriteContext` (`{ source }`) and records `change_log` rows in the same transaction.
- Internal packages export TypeScript source (`"exports": "./src/index.ts"`) and import with `.ts` extensions;
  the Hub runs under `tsx`.
- Domain logic lives in `packages/*`; `apps/*` are thin adapters (routes, tool registrations, UI).
- `form-engine` stays pure (no DOM, no I/O) so it runs in both Node and the extension and is easy to test.
- Schema changes only through Drizzle migrations — never edit an applied migration.
- Biome for lint/format; Vitest for tests, colocated as `*.test.ts`.

## Invariants — do not break these

1. **Latest data always.** No caching of profile or answers in the Hub, MCP layer, or extension. Read through
   `core` services on every call.
2. **Local only.** The Hub binds loopback; every surface (REST, MCP, WS) requires the Hub token.
3. **Never fabricate.** MCP tools and the skill only fill values from stored data or from the user. Unknown →
   ask the user (interactive) or `questions_defer` (unattended).
4. **No CAPTCHA/bot-check bypass.** Detect, report as a blocker, pause, hand off to the user.
5. **Every submit needs the user's click.** Enforced in the Hub + extension, not configurable, and not bypassable
   by any tool sequence. `dry_run` additionally blocks submits entirely.
6. **Every profile/answer write is audited** in `change_log` with its source (`web`, `mcp`, `resume_import`).
7. **Sensitive data** (SSN, DOB, bank details) is never persisted. EEO data is opt-in.
8. **Tests never hit live job sites.** Add a fixture under `fixtures/forms/` instead.
9. **LLM-agnostic.** Only `packages/llm` may import a vendor SDK. MCP tools, the skill, and prompts must work with
   any MCP client — no client-specific features.

## Testing

- Core/services: in-memory SQLite. REST: `fastify.inject`. MCP tools: SDK in-memory transport.
- Extension: Playwright with the unpacked extension against `fixtures/forms/*`.
- LLM calls are mocked or replayed from recordings in tests.

## Conventions

- Conventional commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`), scoped by package when useful,
  e.g. `feat(form-engine): map yes/no synonyms`. Explain the "why".
- One concern per PR. Architectural decisions get an ADR in `docs/adr/NNN-title.md`.
- Keep `docs/PLAN.md` and this file in sync when structure, commands, or invariants change.
