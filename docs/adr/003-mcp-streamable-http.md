# ADR 003: MCP over Streamable HTTP, with a stdio proxy

- Status: accepted
- Date: 2026-12-06

## Context

The project must work with any MCP-capable LLM client. Some clients support remote/HTTP servers, others only
launch stdio servers.

## Decision

The Hub exposes MCP via the Streamable HTTP transport at `http://127.0.0.1:4319/mcp`, authenticated with the Hub
token as a Bearer header. The `aja-mcp` package provides a stdio entry point that proxies to the Hub and starts it if
it is not running.

## Consequences

- One MCP implementation serves every client.
- Tool calls share the Hub's database connection and extension bridge directly.
