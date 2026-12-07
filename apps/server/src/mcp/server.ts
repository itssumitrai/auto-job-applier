import { existsSync, readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { HUB_VERSION } from "../routes/health.ts";
import { json, type McpContext } from "./context.ts";
import { SERVER_INSTRUCTIONS, workTheQueuePrompt } from "./instructions.ts";
import { registerAnswerTools } from "./tools-answers.ts";
import { registerBrowserTools } from "./tools-browser.ts";
import { registerDocumentTools } from "./tools-documents.ts";
import { registerJobTools } from "./tools-jobs.ts";
import { readProfile, registerProfileTools } from "./tools-profile.ts";
import { registerQueueTools } from "./tools-queue.ts";
import { registerScanTools } from "./tools-scan.ts";

function skillText(ctx: McpContext): string {
  if (ctx.skillPath && existsSync(ctx.skillPath)) {
    // Drop YAML front matter; prompts only need the body.
    return readFileSync(ctx.skillPath, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
  }
  return SERVER_INSTRUCTIONS;
}

/** Builds the MCP server: tools, resources and prompts over the shared core. */
export function createMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer(
    { name: "auto-job-applier", title: "Auto Job Applier", version: HUB_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );

  registerProfileTools(server, ctx);
  registerAnswerTools(server, ctx);
  registerDocumentTools(server, ctx);
  registerBrowserTools(server, ctx);
  registerJobTools(server, ctx);
  registerQueueTools(server, ctx);
  registerScanTools(server, ctx);

  server.registerResource(
    "profile",
    "aja://profile",
    { title: "Profile", description: "The user's full current profile as JSON", mimeType: "application/json" },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(readProfile(ctx)) }],
    }),
  );

  server.registerResource(
    "answers",
    "aja://answers",
    { title: "Answer bank", description: "Every saved question and answer", mimeType: "application/json" },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            ctx.core.answers.list().map(({ question, answer, scope, scopeRef }) => ({
              question,
              answer,
              ...(scope === "company" ? { company: scopeRef } : {}),
            })),
          ),
        },
      ],
    }),
  );

  server.registerPrompt(
    "job-apply-guide",
    { title: "Job application guide", description: "How to use these tools to fill job applications" },
    async () => ({ messages: [{ role: "user", content: { type: "text", text: skillText(ctx) } }] }),
  );

  server.registerPrompt(
    "work-the-queue",
    {
      title: "Apply to my queued jobs",
      description: "Apply to queued jobs one by one. Unattended mode leaves questions in the web inbox.",
      argsSchema: {
        unattended: z.enum(["yes", "no"]).optional().describe("yes if you won't be watching the chat"),
        limit: z.string().regex(/^\d+$/).optional().describe("Maximum number of jobs"),
      },
    },
    async ({ unattended, limit }) => ({
      messages: [
        {
          role: "user",
          content: { type: "text", text: workTheQueuePrompt(unattended === "yes", limit ? Number(limit) : null) },
        },
      ],
    }),
  );

  server.registerPrompt(
    "import-resume",
    {
      title: "Import my resume",
      description: "Parse the uploaded resume into the profile using this chat's LLM",
      argsSchema: { documentId: z.string().optional() },
    },
    async ({ documentId }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Import my resume${documentId ? ` (document ${documentId})` : ""} into my job-application profile. ` +
              "Call resume_get_unparsed, extract the data exactly as the schema describes without inventing anything, " +
              "call profile_import_preview, show me the proposed changes, and apply only what I approve with " +
              "profile_import_apply.",
          },
        },
      ],
    }),
  );

  return server;
}

export { json };
