import { describe, expect, it } from "vitest";
import { mcpSetup } from "./mcp-setup.ts";

const setup = mcpSetup({
  mcpUrl: "http://127.0.0.1:4319/mcp",
  token: "secret",
  stdioProxyPath: "/repo/apps/mcp-stdio/bin/aja-mcp.js",
  pluginDir: "/repo/plugin",
});

describe("MCP client setup", () => {
  it("covers terminal, editor, desktop and local-model clients", () => {
    expect(setup.clients.map((c) => c.id)).toEqual([
      "claude-code",
      "claude-desktop",
      "codex",
      "gemini-cli",
      "cursor",
      "vscode",
      "windsurf",
      "cline",
      "opencode",
      "lm-studio",
      "http",
      "stdio",
    ]);
    expect(setup.clients.filter((c) => c.localModels).map((c) => c.id)).toEqual(
      expect.arrayContaining(["codex", "cline", "opencode", "lm-studio"]),
    );
  });

  it("gives valid config files: HTTP clients carry the token, stdio clients the proxy", () => {
    for (const client of setup.clients.filter((c) => c.language === "json")) {
      const config = JSON.parse(client.snippet) as Record<string, Record<string, unknown>>;
      const servers = config.mcpServers ?? config.servers ?? config.mcp;
      const entry = JSON.stringify(servers?.["auto-job-applier"]);
      expect(entry, client.id).toMatch(/Bearer secret|aja-mcp\.js/);
    }
    const vscode = JSON.parse(setup.clients.find((c) => c.id === "vscode")?.snippet ?? "{}");
    expect(vscode.servers["auto-job-applier"]).toMatchObject({ type: "http", url: "http://127.0.0.1:4319/mcp" });
  });

  it("offers the plugin for Claude Code and pasted instructions elsewhere", () => {
    const [claudeCode, ...others] = setup.clients;
    expect(claudeCode?.skillCommand).toBe(
      "claude plugin marketplace add /repo\nclaude plugin install auto-job-applier",
    );
    expect(others.every((c) => !c.skillCommand && c.skill.startsWith("Paste"))).toBe(true);
  });

  it("leaves out stdio-only clients when the proxy isn't available", () => {
    const http = mcpSetup({ mcpUrl: "http://127.0.0.1:4319/mcp", token: "t" });
    expect(http.clients.map((c) => c.id)).toEqual(["claude-code", "cursor", "vscode", "http"]);
  });
});
