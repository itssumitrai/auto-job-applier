import { ExternalLink, X } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../lib/api.ts";
import { useImportBatch, useJobMutations, useJobs } from "../lib/queries.ts";
import type { ImportOutcome } from "../lib/types.ts";
import { Alert, Badge, Button, Card, Spinner } from "./ui.tsx";

const OUTCOMES: Record<
  ImportOutcome,
  { label: string; tone: "neutral" | "accent" | "success" | "warning" | "danger" }
> = {
  pending: { label: "checking…", tone: "neutral" },
  ready: { label: "ready", tone: "success" },
  duplicate: { label: "duplicate", tone: "neutral" },
  needs_browser: { label: "needs browser", tone: "accent" },
  job_board: { label: "job board", tone: "warning" },
  closed: { label: "closed", tone: "warning" },
  invalid: { label: "invalid", tone: "danger" },
};

/** One row per imported link with its outcome; select jobs to queue or skip them. */
export function ImportReview({ batchId, onClose }: { batchId: string; onClose: () => void }) {
  const batch = useImportBatch(batchId);
  const jobs = useJobs({ batchId });
  const { setStatus } = useJobMutations();
  const [selected, setSelected] = useState<Set<string>>(new Set());

  if (!batch.data) return <Spinner />;
  const { items, status, label } = batch.data;
  const jobById = new Map((jobs.data ?? []).map((j) => [j.id, j]));
  const pending = items.filter((i) => i.outcome === "pending").length;
  // Jobs created by this batch, which can be queued; duplicates point at existing jobs and are left alone.
  const selectable = items.filter((i) => i.jobId && (i.outcome === "ready" || i.outcome === "needs_browser"));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const act = (to: "queued" | "skipped") =>
    setStatus.mutate({ ids: [...selected], status: to }, { onSuccess: () => setSelected(new Set()) });

  return (
    <Card
      title={`Import${label ? `: ${label}` : ""}`}
      actions={
        <Button variant="ghost" onClick={onClose} aria-label="Close import">
          <X className="size-4" />
        </Button>
      }
    >
      <p className="mb-3 text-sm text-muted">
        {status === "processing" ? `Checking ${pending} of ${items.length} links…` : `${items.length} links checked.`}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="w-8 py-1">
                <input
                  type="checkbox"
                  aria-label="Select all jobs"
                  checked={selectable.length > 0 && selectable.every((i) => i.jobId && selected.has(i.jobId))}
                  onChange={(e) =>
                    setSelected(new Set(e.target.checked ? selectable.map((i) => i.jobId as string) : []))
                  }
                />
              </th>
              <th className="py-1">Job</th>
              <th className="py-1">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const job = item.jobId ? jobById.get(item.jobId) : undefined;
              const canSelect = selectable.includes(item);
              const outcome = OUTCOMES[item.outcome];
              return (
                // Links in a batch are unique and never reordered, so the position is a stable key.
                // biome-ignore lint/suspicious/noArrayIndexKey: see above
                <tr key={index} className="border-t border-border align-top">
                  <td className="py-2">
                    {canSelect && item.jobId && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${job?.title ?? item.input}`}
                        checked={selected.has(item.jobId)}
                        onChange={() => toggle(item.jobId as string)}
                      />
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    {job && (
                      <div className="font-medium">
                        {job.title ?? <span className="text-muted">Title not read yet</span>}
                        {job.company && <span className="font-normal text-muted"> · {job.company}</span>}
                        {job.status === "queued" && item.outcome !== "duplicate" && (
                          <span className="ml-2">
                            <Badge tone="accent">queued</Badge>
                          </span>
                        )}
                      </div>
                    )}
                    <a
                      href={item.canonicalUrl ?? item.input}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-full items-center gap-1 truncate text-xs text-muted hover:underline"
                    >
                      <span className="truncate">{item.canonicalUrl ?? item.input}</span>
                      <ExternalLink className="size-3 shrink-0" />
                    </a>
                    {item.reason && <p className="text-xs text-muted">{item.reason}</p>}
                  </td>
                  <td className="py-2">
                    <Badge tone={outcome.tone}>{outcome.label}</Badge>
                    {item.ats && <div className="mt-1 text-xs text-muted">{item.ats}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {setStatus.error && <Alert tone="danger">{errorMessage(setStatus.error)}</Alert>}
      {selectable.length > 0 && (
        <div className="mt-3 flex gap-2">
          <Button
            variant="primary"
            disabled={selected.size === 0}
            busy={setStatus.isPending}
            onClick={() => act("queued")}
          >
            Queue {selected.size || ""} selected
          </Button>
          <Button disabled={selected.size === 0} onClick={() => act("skipped")}>
            Skip
          </Button>
        </div>
      )}
    </Card>
  );
}
