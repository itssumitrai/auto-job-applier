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

/** How to connect one MCP client, teach it the workflow, and start applying. */
export interface ClientSetup {
  id: string;
  name: string;
  kind: "terminal" | "editor" | "desktop" | "other";
  /** Works with models running on the user's machine (Ollama, LM Studio, …). */
  localModels: boolean;
  /** Where the snippet goes and how to get there. */
  connect: string;
  snippet: string;
  language: "shell" | "json" | "toml" | "text";
  /** How to give this client the job-apply skill (beyond the server instructions every client receives). */
  skill: string;
  /** Plugin install command (Claude Code only): skill and MCP config in one step. */
  skillCommand?: string;
  /** How MCP prompts like `work-the-queue` appear in this client, if it supports them. */
  prompts: string | null;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

/**
 * Copy-paste setup for common MCP clients. Only the authenticated web UI can read it (it contains the token).
 * Clients whose HTTP header support is unreliable get the stdio proxy, which needs no header (it reads the token from
 * the data directory and starts the Hub if needed).
 */
export function mcpSetup({ mcpUrl, token, stdioProxyPath, pluginDir, skillPath }: McpSetupOptions) {
  const header = `Bearer ${token}`;
  const stdio = stdioProxyPath ? { command: process.execPath, args: [stdioProxyPath] } : null;
  const cursorStyle = stdio ? json({ mcpServers: { [SERVER_NAME]: stdio } }) : null;
  const pluginInstall = pluginDir
    ? `claude plugin marketplace add ${pluginDir.replace(/\/plugin$/, "")}\nclaude plugin install ${SERVER_NAME}`
    : undefined;
  const pasteSkill = (where: string) => `Paste the job-apply instructions (below) into ${where}.`;

  const clients: (ClientSetup | null)[] = [
    {
      id: "claude-code",
      name: "Claude Code",
      kind: "terminal",
      localModels: false,
      connect: "Run in a terminal, then restart Claude Code:",
      snippet: `claude mcp add --scope user --transport http ${SERVER_NAME} ${mcpUrl} --header "Authorization: ${header}"`,
      language: "shell",
      skill: pluginInstall
        ? "Or install the plugin instead, which adds the MCP server and the job-apply skill together:"
        : pasteSkill("CLAUDE.md"),
      skillCommand: pluginInstall,
      prompts: `Type /mcp__${SERVER_NAME}__work-the-queue`,
    },
    stdio && {
      id: "claude-desktop",
      name: "Claude Desktop",
      kind: "desktop",
      localModels: false,
      connect: "Settings → Developer → Edit config. Add this to claude_desktop_config.json, then restart the app:",
      snippet: cursorStyle ?? "",
      language: "json",
      skill: pasteSkill("a Project's instructions, or attach the job-apply-guide prompt from the + menu"),
      prompts: "Click + → Add from auto-job-applier → work-the-queue",
    },
    stdio && {
      id: "codex",
      name: "Codex CLI",
      kind: "terminal",
      localModels: true,
      connect: "Add to ~/.codex/config.toml, then restart Codex:",
      snippet: `[mcp_servers.${SERVER_NAME}]\ncommand = ${JSON.stringify(stdio.command)}\nargs = ${JSON.stringify(stdio.args)}`,
      language: "toml",
      skill: pasteSkill("~/.codex/AGENTS.md"),
      prompts: null,
    },
    stdio && {
      id: "gemini-cli",
      name: "Gemini CLI",
      kind: "terminal",
      localModels: false,
      connect: "Add to ~/.gemini/settings.json (merge with what's there), then restart. Check with /mcp:",
      snippet: cursorStyle ?? "",
      language: "json",
      skill: pasteSkill("~/.gemini/GEMINI.md"),
      prompts: "Type /work-the-queue",
    },
    {
      id: "cursor",
      name: "Cursor",
      kind: "editor",
      localModels: false,
      connect: "Add to ~/.cursor/mcp.json (or Settings → MCP → Add), then use Agent mode:",
      snippet: json({ mcpServers: { [SERVER_NAME]: { url: mcpUrl, headers: { Authorization: header } } } }),
      language: "json",
      skill: pasteSkill("Settings → Rules → User Rules"),
      prompts: null,
    },
    {
      id: "vscode",
      name: "VS Code (Copilot)",
      kind: "editor",
      localModels: true,
      connect:
        'Command Palette → "MCP: Open User Configuration", add this to mcp.json, then use Copilot Chat in Agent mode:',
      snippet: json({ servers: { [SERVER_NAME]: { type: "http", url: mcpUrl, headers: { Authorization: header } } } }),
      language: "json",
      skill: pasteSkill("a .github/copilot-instructions.md file, or your user instructions"),
      prompts: `Type /mcp.${SERVER_NAME}.work-the-queue`,
    },
    stdio && {
      id: "windsurf",
      name: "Windsurf",
      kind: "editor",
      localModels: false,
      connect: "Add to ~/.codeium/windsurf/mcp_config.json (or Cascade → MCP servers → View raw config), then refresh:",
      snippet: cursorStyle ?? "",
      language: "json",
      skill: pasteSkill("Settings → Cascade → Global rules"),
      prompts: null,
    },
    stdio && {
      id: "cline",
      name: "Cline",
      kind: "editor",
      localModels: true,
      connect: "Cline → MCP Servers → Configure → Configure MCP Servers, and add this to cline_mcp_settings.json:",
      snippet: cursorStyle ?? "",
      language: "json",
      skill: pasteSkill("Cline's Custom Instructions (or a .clinerules file)"),
      prompts: null,
    },
    stdio && {
      id: "opencode",
      name: "opencode",
      kind: "terminal",
      localModels: true,
      connect: "Add to ~/.config/opencode/opencode.json (merge with what's there), then restart:",
      snippet: json({
        $schema: "https://opencode.ai/config.json",
        mcp: { [SERVER_NAME]: { type: "local", command: [stdio.command, ...stdio.args], enabled: true } },
      }),
      language: "json",
      skill: pasteSkill("~/.config/opencode/AGENTS.md"),
      prompts: null,
    },
    stdio && {
      id: "lm-studio",
      name: "LM Studio",
      kind: "desktop",
      localModels: true,
      connect: "Program tab → Install → Edit mcp.json, add this, and enable the server's tools in the chat:",
      snippet: cursorStyle ?? "",
      language: "json",
      skill: pasteSkill("the chat's System Prompt"),
      prompts: null,
    },
    {
      id: "http",
      name: "Other (HTTP)",
      kind: "other",
      localModels: true,
      connect: "Any client that supports Streamable HTTP MCP servers:",
      snippet: `URL: ${mcpUrl}\nHeader: Authorization: ${header}`,
      language: "text",
      skill: pasteSkill("the client's system prompt or rules"),
      prompts: null,
    },
    stdio && {
      id: "stdio",
      name: "Other (stdio)",
      kind: "other",
      localModels: true,
      connect: "Any client that launches stdio MCP servers (starts the Hub if needed). Command and arguments:",
      snippet: `${stdio.command} ${stdio.args.join(" ")}`,
      language: "shell",
      skill: pasteSkill("the client's system prompt or rules"),
      prompts: null,
    },
  ];

  return {
    mcpUrl,
    clients: clients.filter((c): c is ClientSetup => c !== null),
    /** Any client: check the connection, then start. */
    testPrompt: `Use the ${SERVER_NAME} tools to show my profile.`,
    startPrompt: "Apply to my queued jobs one at a time. Ask me anything you can't answer from my saved data.",
    unattendedPrompt:
      "Apply to my queued jobs one at a time. I'm not watching: leave questions you can't answer in my inbox and move on.",
    skill: {
      pluginDir: pluginDir ?? null,
      claudeCodeInstall: pluginInstall ?? null,
      markdown: skillPath && existsSync(skillPath) ? readFileSync(skillPath, "utf8") : null,
    },
  };
}

export type McpSetup = ReturnType<typeof mcpSetup>;

export function registerMcpSetupRoutes(app: FastifyInstance, options: McpSetupOptions): void {
  app.get("/api/mcp/setup", async () => mcpSetup(options));
}
