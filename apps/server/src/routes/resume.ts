import { type Core, itemKinds, itemSchemas, profilePatchSchema, profileSchema } from "@aja/core";
import {
  applyImport,
  buildImportPlan,
  defaultSelection,
  extractResumeText,
  parseResume,
  type ResumeImport,
  toImport,
} from "@aja/resume-parser";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { LlmRuntime } from "../llm.ts";

const idParams = z.object({ id: z.string().min(1) });

const resumeImportSchema = z.object({
  profile: profilePatchSchema,
  items: z.object(Object.fromEntries(itemKinds.map((kind) => [kind, z.array(itemSchemas[kind]).default([])]))),
});

const applyBody = z.object({
  import: resumeImportSchema,
  selection: z.object({
    profileFields: z.array(z.enum(Object.keys(profileSchema.shape) as [string, ...string[]])),
    // partialRecord: in Zod 4 an enum-keyed `record` requires every key.
    items: z.partialRecord(z.enum(itemKinds), z.array(z.number().int().nonnegative())),
  }),
});

export function registerResumeRoutes(app: FastifyInstance, core: Core, runtime: LlmRuntime): void {
  /**
   * Extracts and structures a stored resume, then compares it with current data. Nothing is saved to the profile
   * until the user reviews the plan and calls `/api/resume-import/apply`.
   */
  app.post("/api/documents/:id/parse", async (request) => {
    const { id } = idParams.parse(request.params);
    const doc = core.documents.get(id);
    const text = doc.parsedText ?? (await extractResumeText(core.documents.readContent(id), doc.mimeType));
    if (doc.parsedText === null) core.documents.setParsedText(id, text);

    const llm = runtime.defaultClient();
    let warning: string | null = null;
    let parsed: Awaited<ReturnType<typeof parseResume>>;
    try {
      parsed = await parseResume(text, llm?.client);
    } catch (error) {
      warning = `The connected LLM failed (${(error as Error).message}); showing basic contact details only.`;
      parsed = await parseResume(text);
    }

    const imp = toImport(parsed.resume);
    const plan = buildImportPlan(core, imp);
    return {
      method: parsed.method,
      llmConnection: llm ? { id: llm.connection.id, name: llm.connection.name } : null,
      warning,
      import: imp,
      plan,
      defaultSelection: defaultSelection(plan),
    };
  });

  app.post("/api/resume-import/apply", async (request) => {
    const body = applyBody.parse(request.body);
    return applyImport(core, body.import as ResumeImport, body.selection as Parameters<typeof applyImport>[2]);
  });
}
