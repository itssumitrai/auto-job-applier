# ADR 001: One long-running local Hub process

- Status: accepted
- Date: 2026-12-06

## Context

The system has four consumers of the same user data: the web UI, MCP clients (LLMs), the Chrome extension, and the
job scanner. MCP servers are often spawned per LLM session over stdio. The extension needs a stable endpoint to
connect to, and every consumer must see the latest data.

## Decision

Run a single Hub process (`apps/server`) bound to `127.0.0.1:4319` that serves the REST API, the MCP endpoint
(Streamable HTTP at `/mcp`), the extension WebSocket bridge (`/ws/ext`), SSE change events, and the scanner
scheduler. A small `aja-mcp` stdio proxy forwards to the Hub for stdio-only MCP clients.

## Consequences

- The extension stays connected regardless of which (if any) LLM session is open.
- No caching layer is needed: every consumer reads through `@aja/core` in one process.
- The Hub must be running; the stdio proxy starts it on demand.
- Every surface needs auth because any local process can reach loopback ports (token + Host check + CSRF header).
