import { CheckCircle2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from "../components/ui.tsx";
import { errorMessage } from "../lib/api.ts";
import { useQuestionMutations, useQuestions } from "../lib/queries.ts";
import type { PendingQuestionDto } from "../lib/types.ts";

/** Questions the AI couldn't answer during unattended runs. Answers are saved to the answer bank. */
export function InboxPage() {
  const questions = useQuestions("open");
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inbox"
        description="Questions from job applications that your saved answers didn't cover. Answer once; it's saved and reused."
      />
      {notice && <Alert tone="success">{notice}</Alert>}
      {!questions.data ? (
        <Spinner />
      ) : questions.data.length === 0 ? (
        <EmptyState>
          <CheckCircle2 className="mx-auto mb-1 size-5" /> Nothing waiting for you.
        </EmptyState>
      ) : (
        questions.data.map((q) => <QuestionCard key={q.id} question={q} onDone={setNotice} />)
      )}
    </div>
  );
}

function QuestionCard({ question, onDone }: { question: PendingQuestionDto; onDone: (message: string) => void }) {
  const { answer, dismiss } = useQuestionMutations();
  const multi = question.fieldType === "checkbox_group" || question.fieldType === "multi_choice";
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [scope, setScope] = useState<"global" | "company">("global");
  const value: string | string[] = question.options.length ? (multi ? picked : (picked[0] ?? "")) : text.trim();
  const empty = Array.isArray(value) ? value.length === 0 : value === "";

  const done = (requeued: number) =>
    onDone(
      requeued
        ? `Saved. ${requeued} job${requeued > 1 ? "s" : ""} went back to the queue.`
        : "Saved to your answer bank.",
    );

  function submit(event: FormEvent) {
    event.preventDefault();
    answer.mutate({ id: question.id, answer: value, scope }, { onSuccess: (r) => done(r.requeuedJobIds.length) });
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <p className="font-medium">{question.question}</p>
          <div className="mt-1 flex flex-wrap gap-1 text-xs text-muted">
            {question.company && <Badge>{question.company}</Badge>}
            <span>asked {new Date(question.createdAt).toLocaleDateString()}</span>
          </div>
        </div>

        {question.options.length === 0 ? (
          <Textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Your answer" />
        ) : multi ? (
          <div className="flex flex-col gap-1">
            {question.options.map((option) => (
              <Checkbox
                key={option}
                label={option}
                checked={picked.includes(option)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, option] : p.filter((o) => o !== option)))}
              />
            ))}
          </div>
        ) : (
          <Select value={picked[0] ?? ""} onChange={(e) => setPicked([e.target.value])} aria-label="Your answer">
            <option value="">Choose…</option>
            {question.options.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </Select>
        )}

        {question.company && (
          <Field label="Use this answer for">
            <Select value={scope} onChange={(e) => setScope(e.target.value as "global" | "company")}>
              <option value="global">All companies</option>
              <option value="company">Only {question.company}</option>
            </Select>
          </Field>
        )}

        {(answer.error || dismiss.error) && <Alert tone="danger">{errorMessage(answer.error ?? dismiss.error)}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={empty} busy={answer.isPending}>
            Save answer
          </Button>
          <Button
            variant="ghost"
            busy={dismiss.isPending}
            onClick={() =>
              dismiss.mutate(question.id, {
                onSuccess: (r) =>
                  onDone(r.requeuedJobIds.length ? "Dismissed; the job went back to the queue." : "Dismissed."),
              })
            }
          >
            Dismiss
          </Button>
        </div>
      </form>
    </Card>
  );
}
