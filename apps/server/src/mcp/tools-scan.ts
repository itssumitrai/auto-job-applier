import { boardFromUrl, runScan } from "@aja/scanner";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { json, MCP, type McpContext } from "./context.ts";

export function registerScanTools(server: McpServer, { core, fetch }: McpContext): void {
  server.registerTool(
    "scan_sources_list",
    {
      title: "Job boards being scanned",
      description: "The Greenhouse, Lever and Ashby boards scanned on a schedule, with each one's last result.",
      inputSchema: {},
    },
    async () => json(core.scanSources.list()),
  );

  server.registerTool(
    "scan_source_add",
    {
      title: "Scan a job board",
      description:
        "Add a company's Greenhouse, Lever or Ashby job board (paste any link to the board or one of its jobs) and " +
        "scan it now. Matching jobs are saved and scored against the user's preferences; strong matches are queued.",
      inputSchema: { url: z.string() },
    },
    async ({ url }) => {
      const board = boardFromUrl(url);
      if (!board) return json({ error: "That isn't a Greenhouse, Lever or Ashby job board link" });
      const { scanSource } = core.scanSources.add(board, MCP);
      return json({ scanSource, result: await runScan(core, scanSource, fetch) });
    },
  );
}
