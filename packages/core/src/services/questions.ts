import { and, desc, eq, inArray } from "drizzle-orm";
import { jobs, pendingQuestions } from "../db/schema.ts";
import {
  type QuestionAnswer,
  type QuestionDefer,
  questionAnswerSchema,
  questionDeferSchema,
} from "../schemas/questions.ts";
import { normalizeCompany, normalizeQuestion } from "../text.ts";
import type { AnswersService } from "./answers.ts";
import type { ChangeLogService } from "./change-log.ts";
import type { ServiceDeps, WriteContext } from "./context.ts";
import { NotFoundError } from "./items.ts";

export type PendingQuestion = typeof pendingQuestions.$inferSelect;

const sameCompany = (a: string | null, b: string | null) =>
  (a ? normalizeCompany(a) : "") === (b ? normalizeCompany(b) : "");

/**
 * The inbox of deferred questions. Answering one saves it to the answer bank (so it's never asked again), resolves
 * every open duplicate it covers, and re-queues jobs that were only waiting on it.
 */
export function createQuestionsService({ db, bus }: ServiceDeps, changeLog: ChangeLogService, answers: AnswersService) {
  function getById(id: string): PendingQuestion {
    const row = db.select().from(pendingQuestions).where(eq(pendingQuestions.id, id)).get();
    if (!row) throw new NotFoundError("pending_question", id);
    return row;
  }

  const emit = (entityId: string, action: "create" | "update", source: WriteContext["source"]) =>
    bus.emit("change", { entity: "pending_question", entityId, action, source });

  /** Jobs in `needs_input` with no open questions left go back to the queue. */
  function requeue(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    jobIds: string[],
    source: WriteContext["source"],
  ) {
    const requeued: string[] = [];
    for (const jobId of new Set(jobIds)) {
      const job = tx.select().from(jobs).where(eq(jobs.id, jobId)).get();
      if (job?.status !== "needs_input") continue;
      const open = tx
        .select()
        .from(pendingQuestions)
        .where(and(eq(pendingQuestions.jobId, jobId), eq(pendingQuestions.status, "open")))
        .get();
      if (open) continue;
      tx.update(jobs).set({ status: "queued", updatedAt: new Date() }).where(eq(jobs.id, jobId)).run();
      changeLog.record(tx, [
        {
          entity: "job",
          entityId: jobId,
          action: "update",
          field: "status",
          oldValue: "needs_input",
          newValue: "queued",
          source,
        },
      ]);
      requeued.push(jobId);
    }
    return requeued;
  }

  return {
    get: getById,

    list(status: PendingQuestion["status"] = "open"): PendingQuestion[] {
      return db
        .select()
        .from(pendingQuestions)
        .where(eq(pendingQuestions.status, status))
        .orderBy(desc(pendingQuestions.createdAt))
        .all();
    },

    countOpen(): number {
      return db.select().from(pendingQuestions).where(eq(pendingQuestions.status, "open")).all().length;
    },

    /** Records a question for the user. The same open question for the same company is recorded once. */
    defer(input: QuestionDefer, { source }: WriteContext): { question: PendingQuestion; created: boolean } {
      const data = questionDeferSchema.parse(input);
      const normalizedKey = normalizeQuestion(data.question);
      const existing = db
        .select()
        .from(pendingQuestions)
        .where(and(eq(pendingQuestions.normalizedKey, normalizedKey), eq(pendingQuestions.status, "open")))
        .all()
        .find((q) => sameCompany(q.company, data.company) && (q.jobId === data.jobId || !data.jobId));
      if (existing) return { question: existing, created: false };
      const question = db
        .insert(pendingQuestions)
        .values({ ...data, normalizedKey })
        .returning()
        .get();
      emit(question.id, "create", source);
      return { question, created: true };
    },

    /** Saves the user's answer to the answer bank and resolves this and matching open questions. */
    answer(id: string, input: QuestionAnswer, ctx: WriteContext) {
      const data = questionAnswerSchema.parse(input);
      const result = db.transaction((tx) => {
        const question = tx.select().from(pendingQuestions).where(eq(pendingQuestions.id, id)).get();
        if (!question) throw new NotFoundError("pending_question", id);
        if (data.scope === "company" && !question.company) {
          throw Object.assign(new Error("This question has no company; save it for all companies instead"), {
            statusCode: 400,
          });
        }
        const saved = answers.save(
          {
            question: question.question,
            answer: data.answer,
            answerType:
              data.answerType ??
              (typeof data.answer === "boolean" ? "boolean" : Array.isArray(data.answer) ? "multi_choice" : "text"),
            scope: data.scope,
            company: data.scope === "company" ? question.company : null,
          },
          ctx,
        );
        // A global answer covers the question everywhere; a company answer only for that company.
        const covered = tx
          .select()
          .from(pendingQuestions)
          .where(and(eq(pendingQuestions.normalizedKey, question.normalizedKey), eq(pendingQuestions.status, "open")))
          .all()
          .filter((q) => q.id === id || data.scope === "global" || sameCompany(q.company, question.company));
        tx.update(pendingQuestions)
          .set({ status: "answered", answerId: saved.answer.id, resolvedAt: new Date() })
          .where(
            inArray(
              pendingQuestions.id,
              covered.map((q) => q.id),
            ),
          )
          .run();
        const requeuedJobIds = requeue(
          tx,
          covered.flatMap((q) => (q.jobId ? [q.jobId] : [])),
          ctx.source,
        );
        return { answer: saved.answer, resolved: covered.map((q) => q.id), requeuedJobIds };
      });
      for (const qid of result.resolved) emit(qid, "update", ctx.source);
      for (const jobId of result.requeuedJobIds)
        bus.emit("change", { entity: "job", entityId: jobId, action: "update", source: ctx.source });
      return result;
    },

    /** The user won't answer (e.g. irrelevant question); the job is re-queued if nothing else is open. */
    dismiss(id: string, ctx: WriteContext) {
      const requeuedJobIds = db.transaction((tx) => {
        const question = tx.select().from(pendingQuestions).where(eq(pendingQuestions.id, id)).get();
        if (!question) throw new NotFoundError("pending_question", id);
        tx.update(pendingQuestions)
          .set({ status: "dismissed", resolvedAt: new Date() })
          .where(eq(pendingQuestions.id, id))
          .run();
        return requeue(tx, question.jobId ? [question.jobId] : [], ctx.source);
      });
      emit(id, "update", ctx.source);
      return { requeuedJobIds };
    },
  };
}

export type QuestionsService = ReturnType<typeof createQuestionsService>;
