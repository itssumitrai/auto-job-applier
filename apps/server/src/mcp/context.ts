import type { Core } from "@aja/core";
import type { ResumeImport } from "@aja/resume-parser";
import type { Fetch } from "@aja/scanner";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ExtensionBridge } from "../bridge/bridge.ts";

export interface McpContext {
  core: Core;
  bridge: ExtensionBridge;
  fetch: Fetch;
  /** Path to the job-apply SKILL.md, served as MCP prompts for clients without skill support. */
  skillPath?: string;
  /**
   * Resume import previews awaiting the user's approval. Lives here, not in a tool, because the HTTP transport is
   * stateless: each request gets a fresh McpServer.
   */
  importPreviews: Map<string, { imp: ResumeImport; expires: number }>;
}

export function createMcpContext(core: Core, bridge: ExtensionBridge, fetch: Fetch, skillPath?: string): McpContext {
  return { core, bridge, fetch, skillPath, importPreviews: new Map() };
}

export const MCP = { source: "mcp" } as const;

/** Tool results are compact JSON so they cost few tokens; dates serialize as ISO strings. */
export function json(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}
