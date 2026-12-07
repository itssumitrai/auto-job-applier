import { z } from "zod";

export const documentKindSchema = z.enum(["resume", "cover_letter", "transcript", "other"]);
export type DocumentKind = z.infer<typeof documentKindSchema>;

export const ALLOWED_DOCUMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
};

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const documentPatchSchema = z.object({
  kind: documentKindSchema.optional(),
  isDefault: z.literal(true).optional(),
});
export type DocumentPatch = z.infer<typeof documentPatchSchema>;
