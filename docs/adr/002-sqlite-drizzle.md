# ADR 002: SQLite with Drizzle, JSON documents for profile data

- Status: accepted
- Date: 2026-12-06

## Context

Single-user, local-first app; data must survive restarts, be backed up as a file, and need zero setup.

## Decision

- SQLite via `better-sqlite3` in WAL mode, accessed through Drizzle ORM; schema changes only via drizzle-kit
  migrations in `packages/core/drizzle`.
- The singleton profile and list-shaped sections (experience, education, skills, …) are stored as JSON documents
  validated by Zod on every read and write. Adding a profile field therefore needs no migration.
- Entities that are queried or indexed (answers, jobs, applications, change log) use real columns.
- Services are synchronous: `better-sqlite3` is synchronous and Drizzle transactions on it cannot `await`.
  Async/await is used at the edges (HTTP, MCP, network).

## Consequences

- Very simple deployment and backup (`aja.db` file).
- Querying inside profile JSON needs `json_extract`; acceptable because those sections are always read whole.
- Swapping to an async driver later would require making services async.
