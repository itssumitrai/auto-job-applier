import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { and, desc, eq, ne } from "drizzle-orm";
import { documents } from "../db/schema.ts";
import {
  ALLOWED_DOCUMENT_TYPES,
  type DocumentKind,
  type DocumentPatch,
  documentPatchSchema,
  MAX_DOCUMENT_BYTES,
} from "../schemas/documents.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";
import { NotFoundError } from "./items.ts";

export type StoredDocument = typeof documents.$inferSelect;

export class InvalidDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidDocumentError";
  }
}

export interface NewDocument {
  kind: DocumentKind;
  filename: string;
  mimeType: string;
  content: Buffer;
}

/** Uploaded files (resumes, cover letters). Bytes live under `filesDir`; metadata in the `documents` table. */
export function createDocumentsService({ db, bus }: ServiceDeps, changeLog: ChangeLogService, filesDir: string) {
  function getById(id: string): StoredDocument {
    const row = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!row) throw new NotFoundError("document", id);
    return row;
  }

  return {
    get: getById,

    list(kind?: DocumentKind): StoredDocument[] {
      return db
        .select()
        .from(documents)
        .where(kind ? eq(documents.kind, kind) : undefined)
        .orderBy(desc(documents.createdAt))
        .all();
    },

    getDefault(kind: DocumentKind): StoredDocument | undefined {
      return (
        db
          .select()
          .from(documents)
          .where(and(eq(documents.kind, kind), eq(documents.isDefault, true)))
          .get() ?? db.select().from(documents).where(eq(documents.kind, kind)).orderBy(desc(documents.createdAt)).get()
      );
    },

    readContent(id: string): Buffer {
      return readFileSync(getById(id).storagePath);
    },

    /** Stores the file; the first document of a kind becomes its default. */
    add({ kind, filename, mimeType, content }: NewDocument, { source }: WriteContext): StoredDocument {
      const ext = ALLOWED_DOCUMENT_TYPES[mimeType];
      if (!ext) throw new InvalidDocumentError(`Unsupported file type: ${mimeType}`);
      if (content.byteLength === 0) throw new InvalidDocumentError("File is empty");
      if (content.byteLength > MAX_DOCUMENT_BYTES) throw new InvalidDocumentError("File is larger than 10 MB");

      const sha256 = createHash("sha256").update(content).digest("hex");
      const dir = join(filesDir, kind);
      mkdirSync(dir, { recursive: true });
      const storagePath = join(dir, `${sha256}.${ext}`);
      writeFileSync(storagePath, content);

      return db.transaction((tx) => {
        const hasDefault = tx
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.kind, kind), eq(documents.isDefault, true)))
          .get();
        const row = tx
          .insert(documents)
          .values({
            kind,
            filename,
            mimeType,
            sizeBytes: content.byteLength,
            sha256,
            storagePath,
            isDefault: !hasDefault,
          })
          .returning()
          .get();
        changeLog.record(tx, [
          { entity: "document", entityId: row.id, action: "create", newValue: { kind, filename }, source },
        ]);
        bus.emit("change", { entity: "document", entityId: row.id, action: "create", source });
        return row;
      });
    },

    update(id: string, patch: DocumentPatch, { source }: WriteContext): StoredDocument {
      const parsed = documentPatchSchema.parse(patch);
      return db.transaction((tx) => {
        const existing = getById(id);
        const kind = parsed.kind ?? existing.kind;
        if (parsed.isDefault) {
          tx.update(documents)
            .set({ isDefault: false })
            .where(and(eq(documents.kind, kind), ne(documents.id, id)))
            .run();
        }
        const row = tx
          .update(documents)
          .set({ kind, isDefault: parsed.isDefault ?? existing.isDefault })
          .where(eq(documents.id, id))
          .returning()
          .get();
        changeLog.record(tx, [{ entity: "document", entityId: id, action: "update", newValue: parsed, source }]);
        bus.emit("change", { entity: "document", entityId: id, action: "update", source });
        return row;
      });
    },

    /** Saves extracted text so the resume never has to be re-read from disk for parsing. */
    setParsedText(id: string, parsedText: string): void {
      db.update(documents).set({ parsedText }).where(eq(documents.id, id)).run();
    },

    remove(id: string, { source }: WriteContext): void {
      const existing = getById(id);
      db.transaction((tx) => {
        tx.delete(documents).where(eq(documents.id, id)).run();
        changeLog.record(tx, [
          { entity: "document", entityId: id, action: "delete", oldValue: { filename: existing.filename }, source },
        ]);
      });
      // Identical uploads share a file (content-addressed), so only delete it when nothing else points at it.
      const stillUsed = db.select().from(documents).where(eq(documents.storagePath, existing.storagePath)).get();
      if (!stillUsed) rmSync(existing.storagePath, { force: true });
      bus.emit("change", { entity: "document", entityId: id, action: "delete", source });
    },
  };
}

export type DocumentsService = ReturnType<typeof createDocumentsService>;
