import { boardFromUrl, resolveLinkedInApply, runScan } from "@aja/scanner";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { browserRequest } from "../bridge/browser-request.ts";
import { json, MCP, type McpContext } from "./context.ts";

export function registerScanTools(server: McpServer, { core, fetch, bridge }: McpContext): void {
  const browser = browserRequest(bridge);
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
        "Add a company's Greenhouse, Lever or Ashby job board (paste any link to the board or one of its jobs), or a " +
        "LinkedIn job search URL if the user turned on LinkedIn scanning in Settings, and " +
        "scan it now. Matching jobs are saved and scored against the user's preferences; strong matches are queued.",
      inputSchema: { url: z.string() },
    },
    async ({ url }) => {
      const board = boardFromUrl(url);
      if (!board)
        return json({ error: "That isn't a Greenhouse, Lever or Ashby job board link, or a LinkedIn search" });
      if (board.type === "linkedin_search" && !core.settings.get("app").linkedinScanning) {
        return json({ error: "LinkedIn scanning is off. Only the user can turn it on, in Settings." });
      }
      const { scanSource } = core.scanSources.add(board, MCP);
      return json({ scanSource, result: await runScan(core, scanSource, { fetch, browser }) });
    },
  );

  server.registerTool(
    "job_resolve_apply",
    {
      title: "Find a LinkedIn job's application page",
      description:
        "For a LinkedIn job: open it in the user's browser (background tab) and find where applications go. Saves " +
        "the result on the job. `external` → browser_open the applyUrl and fill it as usual; `easy_apply` → the form " +
        "is LinkedIn's own Easy Apply dialog on the job page; `none` → tell the user. Never applies by itself.",
      inputSchema: { jobId: z.string() },
    },
    async ({ jobId }) => json(await resolveLinkedInApply(core, jobId, browser)),
  );
}
