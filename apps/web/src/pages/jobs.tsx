import { ExternalLink, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { AddLinks } from "../components/add-links.tsx";
import { ImportReview } from "../components/import-review.tsx";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui.tsx";
import { useJobCounts, useJobMutations, useJobs } from "../lib/queries.ts";
import type { JobStatus } from "../lib/types.ts";

const TABS: { label: string; status?: JobStatus[] }[] = [
  { label: "All" },
  { label: "To review", status: ["discovered"] },
  { label: "Queued", status: ["queued"] },
  { label: "In progress", status: ["in_progress", "needs_input"] },
  { label: "Applied", status: ["submitted"] },
  { label: "Other", status: ["skipped", "failed", "duplicate"] },
];

const STATUS_TONE: Record<JobStatus, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  discovered: "neutral",
  queued: "accent",
  in_progress: "accent",
  needs_input: "warning",
  submitted: "success",
  skipped: "neutral",
  failed: "danger",
  duplicate: "neutral",
};

export function JobsPage() {
  const [batchId, setBatchId] = useState<string | null>(null);
  const [tab, setTab] = useState(0);
  const [q, setQ] = useState("");
  const status = TABS[tab]?.status;
  const jobs = useJobs({ status, q: q.trim() || undefined });
  const counts = useJobCounts();
  const { setStatus, remove } = useJobMutations();
  const tabCount = (s?: JobStatus[]) =>
    Object.entries(counts.data ?? {})
      .filter(([k]) => !s || s.includes(k as JobStatus))
      .reduce((sum, [, n]) => sum + (n ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jobs"
        description="Jobs to apply to. Add links here or ask your AI client; queued jobs are applied to one by one."
      />

      <Card title="Add links">
        <AddLinks onStarted={setBatchId} />
      </Card>

      {batchId && <ImportReview batchId={batchId} onClose={() => setBatchId(null)} />}

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1" role="tablist">
            {TABS.map((t, i) => (
              <button
                key={t.label}
                type="button"
                role="tab"
                aria-selected={tab === i}
                onClick={() => setTab(i)}
                className={`rounded-md px-2.5 py-1 text-sm ${tab === i ? "bg-bg font-medium" : "text-muted hover:bg-bg"}`}
              >
                {t.label} <span className="text-xs text-muted">{tabCount(t.status)}</span>
              </button>
            ))}
          </div>
          <div className="relative ml-auto w-full sm:w-56">
            <Search className="pointer-events-none absolute top-2 left-2 size-4 text-muted" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search title or company"
              className="pl-8"
            />
          </div>
        </div>

        {!jobs.data ? (
          <Spinner />
        ) : jobs.data.length === 0 ? (
          <EmptyState>No jobs here yet.</EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {jobs.data.map((job) => (
              <li key={job.id} className="flex flex-wrap items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{job.title ?? "Untitled job"}</span>
                    <Badge tone={STATUS_TONE[job.status]}>{job.status.replace("_", " ")}</Badge>
                    {job.priority > 0 && <Badge tone="warning">priority</Badge>}
                    {job.score !== null && (
                      <span title={job.scoreReasons?.join("\n")}>
                        <Badge tone={job.score >= 70 ? "success" : "neutral"}>match {Math.round(job.score)}</Badge>
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-muted">
                    {[job.company, job.location, job.ats].filter(Boolean).join(" · ") || "Details not read yet"}
                  </p>
                  <a
                    href={job.applyUrl ?? job.canonicalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex max-w-full items-center gap-1 text-xs text-muted hover:underline"
                  >
                    <span className="truncate">{job.canonicalUrl}</span>
                    <ExternalLink className="size-3 shrink-0" />
                  </a>
                </div>
                <div className="flex gap-1">
                  {(job.status === "discovered" || job.status === "skipped") && (
                    <Button onClick={() => setStatus.mutate({ ids: [job.id], status: "queued" })}>Queue</Button>
                  )}
                  {job.status === "queued" && (
                    <Button onClick={() => setStatus.mutate({ ids: [job.id], status: "discovered" })}>Unqueue</Button>
                  )}
                  {job.status !== "skipped" && job.status !== "submitted" && (
                    <Button variant="ghost" onClick={() => setStatus.mutate({ ids: [job.id], status: "skipped" })}>
                      Skip
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    aria-label={`Delete ${job.title ?? "job"}`}
                    onClick={() => remove.mutate(job.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
