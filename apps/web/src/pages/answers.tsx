import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from "../components/ui.tsx";
import { errorMessage } from "../lib/api.ts";
import { type AnswerFilters, useAnswerMutations, useAnswers } from "../lib/queries.ts";
import type { AnswerDto } from "../lib/types.ts";

const ANSWER_TYPES = ["text", "boolean", "number", "date", "choice", "multi_choice"] as const;
type AnswerType = (typeof ANSWER_TYPES)[number];

export function formatAnswer(value: unknown): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

interface Draft {
  question: string;
  answerType: AnswerType;
  answer: string;
  scope: "global" | "company";
  company: string;
  tags: string;
}

const emptyDraft: Draft = { question: "", answerType: "text", answer: "", scope: "global", company: "", tags: "" };

function toDraft(a: AnswerDto): Draft {
  const value = a.answer;
  return {
    question: a.question,
    answerType: a.answerType,
    answer: typeof value === "boolean" ? String(value) : Array.isArray(value) ? value.join("\n") : String(value),
    scope: a.scope,
    company: a.scopeRef,
    tags: a.tags.join(", "),
  };
}

function parseAnswer(type: AnswerType, raw: string): unknown {
  if (type === "boolean") return raw === "true";
  if (type === "number") return Number(raw);
  if (type === "multi_choice")
    return raw
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  return raw.trim();
}

function AnswerEditor({ initial, existingId, onDone }: { initial: Draft; existingId?: string; onDone: () => void }) {
  const [draft, setDraft] = useState(initial);
  const { save, update } = useAnswerMutations();
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const busy = save.isPending || update.isPending;
  const error = save.error ?? update.error;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const answer = parseAnswer(draft.answerType, draft.answer);
    const tags = draft.tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    if (existingId) {
      update.mutate(
        { id: existingId, patch: { question: draft.question, answer, answerType: draft.answerType, tags } },
        { onSuccess: onDone },
      );
    } else {
      save.mutate(
        {
          question: draft.question,
          answer,
          answerType: draft.answerType,
          scope: draft.scope,
          company: draft.scope === "company" ? draft.company : null,
          tags,
        },
        { onSuccess: onDone },
      );
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
      {error && (
        <div className="sm:col-span-2">
          <Alert tone="danger">{errorMessage(error)}</Alert>
        </div>
      )}
      <Field label="Question *" className="sm:col-span-2">
        <Input required value={draft.question} onChange={(e) => set({ question: e.target.value })} />
      </Field>
      <Field label="Answer type">
        <Select
          value={draft.answerType}
          onChange={(e) => set({ answerType: e.target.value as AnswerType, answer: "" })}
        >
          {ANSWER_TYPES.map((t) => (
            <option key={t} value={t}>
              {t.replace("_", " ")}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Tags" hint="Comma separated">
        <Input value={draft.tags} onChange={(e) => set({ tags: e.target.value })} />
      </Field>
      <Field label="Answer *" className="sm:col-span-2">
        {draft.answerType === "boolean" ? (
          <Select required value={draft.answer} onChange={(e) => set({ answer: e.target.value })}>
            <option value="">—</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </Select>
        ) : draft.answerType === "text" || draft.answerType === "multi_choice" ? (
          <Textarea
            required
            value={draft.answer}
            placeholder={draft.answerType === "multi_choice" ? "One choice per line" : undefined}
            onChange={(e) => set({ answer: e.target.value })}
          />
        ) : (
          <Input
            required
            type={draft.answerType === "number" ? "number" : "text"}
            placeholder={draft.answerType === "date" ? "YYYY-MM-DD" : undefined}
            value={draft.answer}
            onChange={(e) => set({ answer: e.target.value })}
          />
        )}
      </Field>
      {!existingId && (
        <>
          <Field label="Applies to">
            <Select value={draft.scope} onChange={(e) => set({ scope: e.target.value as Draft["scope"] })}>
              <option value="global">Every application</option>
              <option value="company">One company</option>
            </Select>
          </Field>
          {draft.scope === "company" && (
            <Field label="Company *">
              <Input required value={draft.company} onChange={(e) => set({ company: e.target.value })} />
            </Field>
          )}
        </>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" busy={busy}>
          Save answer
        </Button>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

export function AnswersPage() {
  const [filters, setFilters] = useState<AnswerFilters>({});
  const { data: answers, isLoading } = useAnswers(filters);
  const { remove } = useAnswerMutations();
  const [editing, setEditing] = useState<string | "new" | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Answer bank"
        description="Answers to application questions. The LLM checks here first and saves new answers you give it."
        actions={
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Add answer
          </Button>
        }
      />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <div className="relative min-w-60 flex-1">
            <Search className="absolute top-2 left-2.5 size-4 text-muted" />
            <Input
              className="pl-8"
              placeholder="Search questions"
              value={filters.q ?? ""}
              onChange={(e) => setFilters({ ...filters, q: e.target.value || undefined })}
            />
          </div>
          <Select
            className="w-auto"
            value={filters.scope ?? ""}
            onChange={(e) => setFilters({ ...filters, scope: (e.target.value || undefined) as AnswerFilters["scope"] })}
          >
            <option value="">All scopes</option>
            <option value="global">Every application</option>
            <option value="company">Company-specific</option>
          </Select>
        </div>
        {editing === "new" && (
          <div className="mb-4">
            <AnswerEditor initial={emptyDraft} onDone={() => setEditing(null)} />
          </div>
        )}
        {isLoading && <Spinner />}
        {answers?.length === 0 && <EmptyState>No answers yet. They'll appear here as you answer questions.</EmptyState>}
        <ul className="divide-y divide-border">
          {answers?.map((a) => (
            <li key={a.id} className="py-3">
              {editing === a.id ? (
                <AnswerEditor initial={toDraft(a)} existingId={a.id} onDone={() => setEditing(null)} />
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{a.question}</p>
                    <p className="mt-0.5 text-sm whitespace-pre-wrap">{formatAnswer(a.answer)}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {a.scope === "company" && <Badge tone="accent">{a.scopeRef}</Badge>}
                      <Badge>{a.answerType.replace("_", " ")}</Badge>
                      <Badge>{a.source === "mcp" ? "saved by LLM" : a.source}</Badge>
                      {a.useCount > 0 && <Badge>used {a.useCount}×</Badge>}
                      {a.tags.map((t) => (
                        <Badge key={t}>#{t}</Badge>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" aria-label="Edit" onClick={() => setEditing(a.id)}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label="Delete"
                      onClick={() => {
                        if (confirm("Delete this answer?")) remove.mutate(a.id);
                      }}
                    >
                      <Trash2 className="size-4 text-danger" />
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
