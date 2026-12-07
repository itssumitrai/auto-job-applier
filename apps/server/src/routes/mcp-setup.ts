import { existsSync, readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";

export interface McpSetupOptions {
  /** Public MCP URL, e.g. http://127.0.0.1:4319/mcp. */
  mcpUrl: string;
  token: string;
  /** Absolute path of the `aja-mcp` stdio proxy, for stdio-only clients. */
  stdioProxyPath?: string;
  pluginDir?: string;
  skillPath?: string;
}

const SERVER_NAME = "auto-job-applier";

/** Copy-paste setup for common MCP clients. Only the authenticated web UI can read it (it contains the token). */
export function mcpSetup({ mcpUrl, token, stdioProxyPath, pluginDir, skillPath }: McpSetupOptions) {
  const header = `Bearer ${token}`;
  const stdio = stdioProxyPath ? { command: process.execPath, args: [stdioProxyPath] } : null;
  const json = (value: unknown) => JSON.stringify(value, null, 2);

  const clients = [
    {
      id: "claude-code",
      name: "Claude Code",
      instructions: "Run in a terminal:",
      snippet: `claude mcp add --scope user --transport http ${SERVER_NAME} ${mcpUrl} --header "Authorization: ${header}"`,
    },
    stdio && {
      id: "claude-desktop",
      name: "Claude Desktop",
      instructions: "Add to claude_desktop_config.json (Settings → Developer → Edit config), then restart:",
      snippet: json({ mcpServers: { [SERVER_NAME]: stdio } }),
    },
    stdio && {
      id: "codex",
      name: "Codex CLI",
      instructions: "Add to ~/.codex/config.toml:",
      snippet: `[mcp_servers.${SERVER_NAME}]\ncommand = ${JSON.stringify(stdio.command)}\nargs = ${JSON.stringify(stdio.args)}`,
    },
    {
      id: "cursor",
      name: "Cursor",
      instructions: "Add to ~/.cursor/mcp.json:",
      snippet: json({ mcpServers: { [SERVER_NAME]: { url: mcpUrl, headers: { Authorization: header } } } }),
    },
    {
      id: "http",
      name: "Other (HTTP)",
      instructions: "Any client that supports Streamable HTTP MCP servers:",
      snippet: `URL: ${mcpUrl}\nHeader: Authorization: ${header}`,
    },
    stdio && {
      id: "stdio",
      name: "Other (stdio)",
      instructions: "Any client that launches stdio MCP servers (starts the Hub if needed):",
      snippet: `${stdio.command} ${stdio.args.join(" ")}`,
    },
  ].filter(Boolean);

  return {
    mcpUrl,
    clients,
    skill: {
      pluginDir: pluginDir ?? null,
      claudeCodeInstall: pluginDir
        ? `claude plugin marketplace add ${pluginDir.replace(/\/plugin$/, "")}\nclaude plugin install ${SERVER_NAME}`
        : null,
      markdown: skillPath && existsSync(skillPath) ? readFileSync(skillPath, "utf8") : null,
    },
  };
}

export function registerMcpSetupRoutes(app: FastifyInstance, options: McpSetupOptions): void {
  app.get("/api/mcp/setup", async () => mcpSetup(options));
}
