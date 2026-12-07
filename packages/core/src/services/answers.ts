import { and, asc, desc, eq, like, or, sql } from "drizzle-orm";
import { answers } from "../db/schema.ts";
import {
  type AnswerInput,
  type AnswerPatch,
  type AnswerScope,
  answerInputSchema,
  answerPatchSchema,
} from "../schemas/answers.ts";
import { normalizeCompany, normalizeQuestion, questionSimilarity } from "../text.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";
import { NotFoundError } from "./items.ts";

export type Answer = typeof answers.$inferSelect;

export interface AnswerListQuery {
  /** Substring match on the question text. */
  q?: string;
  scope?: AnswerScope;
  company?: string;
  limit?: number;
}

export interface AnswerMatch {
  answer: Answer;
  /** 1 for exact matches; content-word similarity otherwise. */
  score: number;
  match: "exact" | "similar";
}

export interface AnswerSearchOptions {
  company?: string;
  limit?: number;
  /** Minimum similarity for non-exact matches. */
  minScore?: number;
}

export interface AnswerSaveResult {
  answer: Answer;
  created: boolean;
}

/**
 * The answer bank. Answers are keyed by normalized question + scope, so saving the same question again updates
 * the existing answer instead of creating a duplicate.
 */
export function createAnswersService({ db, bus }: ServiceDeps, changeLog: ChangeLogService) {
  function getById(id: string): Answer {
    const row = db.select().from(answers).where(eq(answers.id, id)).get();
    if (!row) throw new NotFoundError("answer", id);
    return row;
  }

  return {
    get: getById,

    list({ q, scope, company, limit = 500 }: AnswerListQuery = {}): Answer[] {
      const filters = [
        q ? like(answers.question, `%${q}%`) : undefined,
        scope ? eq(answers.scope, scope) : undefined,
        company ? eq(answers.scopeRef, normalizeCompany(company)) : undefined,
      ];
      return db
        .select()
        .from(answers)
        .where(and(...filters))
        .orderBy(asc(answers.question))
        .limit(limit)
        .all();
    },

    /**
     * Exact lookup by normalized question. A company-scoped answer for `company` wins over a global one.
     * Fuzzy matching lives in `@aja/form-engine`; this is the fast path.
     */
    findExact(question: string, company?: string): Answer | undefined {
      const key = normalizeQuestion(question);
      const scopeFilter = company
        ? or(
            eq(answers.scope, "global"),
            and(eq(answers.scope, "company"), eq(answers.scopeRef, normalizeCompany(company))),
          )
        : eq(answers.scope, "global");
      return db
        .select()
        .from(answers)
        .where(and(eq(answers.normalizedKey, key), scopeFilter))
        .orderBy(sql`case when ${answers.scope} = 'company' then 0 else 1 end`)
        .get();
    },

    /**
     * Ranked candidates for a form question: the exact match first, then similarly worded questions. Company-scoped
     * answers for other companies are never returned. The caller (LLM or form engine) decides whether a similar
     * question really means the same thing.
     */
    search(question: string, { company, limit = 5, minScore = 0.4 }: AnswerSearchOptions = {}): AnswerMatch[] {
      const companyRef = company ? normalizeCompany(company) : null;
      const candidates = db
        .select()
        .from(answers)
        .where(
          companyRef
            ? or(eq(answers.scope, "global"), and(eq(answers.scope, "company"), eq(answers.scopeRef, companyRef)))
            : eq(answers.scope, "global"),
        )
        .all();
      const key = normalizeQuestion(question);
      return candidates
        .map((answer): AnswerMatch => {
          if (answer.normalizedKey === key) return { answer, score: 1, match: "exact" };
          return { answer, score: questionSimilarity(question, answer.question), match: "similar" };
        })
        .filter((m) => m.score >= minScore)
        .sort(
          (a, b) =>
            b.score - a.score ||
            Number(b.answer.scope === "company") - Number(a.answer.scope === "company") ||
            b.answer.useCount - a.answer.useCount,
        )
        .slice(0, limit);
    },

    findByCanonicalKey(canonicalKey: string): Answer | undefined {
      return db
        .select()
        .from(answers)
        .where(and(eq(answers.canonicalKey, canonicalKey), eq(answers.scope, "global")))
        .orderBy(desc(answers.updatedAt))
        .get();
    },

    /** Creates the answer, or updates it if the same question already exists in the same scope. */
    save(input: AnswerInput, { source }: WriteContext): AnswerSaveResult {
      const parsed = answerInputSchema.parse(input);
      const normalizedKey = normalizeQuestion(parsed.question);
      const scopeRef = parsed.scope === "company" && parsed.company ? normalizeCompany(parsed.company) : "";

      return db.transaction((tx) => {
        const existing = tx
          .select()
          .from(answers)
          .where(
            and(
              eq(answers.normalizedKey, normalizedKey),
              eq(answers.scope, parsed.scope),
              eq(answers.scopeRef, scopeRef),
            ),
          )
          .get();

        const values = {
          question: parsed.question,
          normalizedKey,
          canonicalKey: parsed.canonicalKey,
          answer: parsed.answer,
          answerType: parsed.answerType,
          scope: parsed.scope,
          scopeRef,
          tags: parsed.tags,
          source,
        };

        if (existing) {
          const row = tx
            .update(answers)
            .set({ ...values, updatedAt: new Date() })
            .where(eq(answers.id, existing.id))
            .returning()
            .get();
          changeLog.record(tx, [
            {
              entity: "answer",
              entityId: row.id,
              action: "update",
              field: "answer",
              oldValue: existing.answer,
              newValue: row.answer,
              source,
            },
          ]);
          bus.emit("change", { entity: "answer", entityId: row.id, action: "update", source });
          return { answer: row, created: false };
        }

        const row = tx.insert(answers).values(values).returning().get();
        changeLog.record(tx, [{ entity: "answer", entityId: row.id, action: "create", newValue: values, source }]);
        bus.emit("change", { entity: "answer", entityId: row.id, action: "create", source });
        return { answer: row, created: true };
      });
    },

    update(id: string, patch: AnswerPatch, { source }: WriteContext): Answer {
      const parsed = answerPatchSchema.parse(patch);
      return db.transaction((tx) => {
        const existing = getById(id);
        const set: Partial<typeof answers.$inferInsert> = { ...parsed, updatedAt: new Date() };
        if (parsed.question) set.normalizedKey = normalizeQuestion(parsed.question);
        const row = tx.update(answers).set(set).where(eq(answers.id, id)).returning().get();
        changeLog.record(
          tx,
          (Object.keys(parsed) as (keyof AnswerPatch)[]).map((field) => ({
            entity: "answer",
            entityId: id,
            action: "update" as const,
            field,
            oldValue: existing[field],
            newValue: row[field],
            source,
          })),
        );
        bus.emit("change", { entity: "answer", entityId: id, action: "update", source });
        return row;
      });
    },

    remove(id: string, { source }: WriteContext): void {
      db.transaction((tx) => {
        const existing = getById(id);
        tx.delete(answers).where(eq(answers.id, id)).run();
        changeLog.record(tx, [{ entity: "answer", entityId: id, action: "delete", oldValue: existing, source }]);
        bus.emit("change", { entity: "answer", entityId: id, action: "delete", source });
      });
    },

    /** Usage stats help rank answers and spot stale ones; not audited. */
    markUsed(id: string): void {
      db.update(answers)
        .set({ useCount: sql`${answers.useCount} + 1`, lastUsedAt: new Date() })
        .where(eq(answers.id, id))
        .run();
    },
  };
}

export type AnswersService = ReturnType<typeof createAnswersService>;
