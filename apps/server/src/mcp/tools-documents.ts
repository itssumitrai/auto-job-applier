import { randomUUID } from "node:crypto";
import { documentKindSchema, itemKinds, profileSchema } from "@aja/core";
import {
  applyImport,
  buildImportPlan,
  defaultSelection,
  extractResumeText,
  type ImportSelection,
  parsedResumeSchema,
  RESUME_SYSTEM_PROMPT,
  toImport,
} from "@aja/resume-parser";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { json, type McpContext } from "./context.ts";

const PREVIEW_TTL_MS = 60 * 60 * 1000;

export function registerDocumentTools(server: McpServer, { core, importPreviews: previews }: McpContext): void {
  server.registerTool(
    "documents_list",
    {
      title: "List documents",
      description:
        "The user's uploaded files (resumes, cover letters). The default resume is used unless told otherwise.",
      inputSchema: { kind: documentKindSchema.optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ kind }) =>
      json(
        core.documents.list(kind).map(({ id, kind, filename, isDefault, createdAt }) => ({
          id,
          kind,
          filename,
          isDefault,
          createdAt,
        })),
      ),
  );

  server.registerTool(
    "resume_get_unparsed",
    {
      title: "Get resume text for parsing",
      description:
        "Returns the text of an uploaded resume (default resume if no id) plus the JSON schema to extract. Use when " +
        "the user wants their resume imported and the app has no LLM of its own. Then call profile_import_preview.",
      inputSchema: { documentId: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ documentId }) => {
      const doc = documentId ? core.documents.get(documentId) : core.documents.getDefault("resume");
      if (!doc) return json({ error: "No resume uploaded yet. Ask the user to upload one in the web app." });
      const text = doc.parsedText ?? (await extractResumeText(core.documents.readContent(doc.id), doc.mimeType));
      if (doc.parsedText === null) core.documents.setParsedText(doc.id, text);
      return json({
        documentId: doc.id,
        filename: doc.filename,
        instructions: RESUME_SYSTEM_PROMPT,
        schema: z.toJSONSchema(parsedResumeSchema),
        text,
      });
    },
  );

  server.registerTool(
    "profile_import_preview",
    {
      title: "Preview resume import",
      description:
        "Compare extracted resume data (matching resume_get_unparsed's schema) with the current profile. Nothing " +
        "is saved. Show the user the proposed changes (especially `locked` fields they edited by hand and " +
        "`duplicateOf` entries), then call profile_import_apply with what they approve.",
      inputSchema: { resume: z.record(z.string(), z.unknown()) },
    },
    async ({ resume }) => {
      const imp = toImport(parsedResumeSchema.parse(resume));
      const plan = buildImportPlan(core, imp);
      const previewId = randomUUID();
      const now = Date.now();
      for (const [id, p] of previews) if (p.expires < now) previews.delete(id);
      previews.set(previewId, { imp, expires: now + PREVIEW_TTL_MS });
      return json({ previewId, plan, suggestedSelection: defaultSelection(plan) });
    },
  );

  server.registerTool(
    "profile_import_apply",
    {
      title: "Apply resume import",
      description:
        "Apply an approved preview: `profileFields` lists profile fields to take from the resume, `items` maps " +
        "each section to the entry indexes to add.",
      inputSchema: {
        previewId: z.string(),
        profileFields: z.array(z.enum(Object.keys(profileSchema.shape) as [string, ...string[]])),
        items: z.partialRecord(z.enum(itemKinds), z.array(z.number().int().nonnegative())),
      },
    },
    async ({ previewId, profileFields, items }) => {
      const preview = previews.get(previewId);
      if (!preview) return json({ error: "Preview expired or unknown; call profile_import_preview again." });
      previews.delete(previewId);
      // The user approved this through the LLM, so it is recorded as an MCP change rather than a silent import.
      return json(applyImport(core, preview.imp, { profileFields, items } as ImportSelection, "mcp"));
    },
  );
}
