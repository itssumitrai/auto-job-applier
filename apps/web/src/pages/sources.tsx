import { Play, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
} from "../components/ui.tsx";
import { errorMessage } from "../lib/api.ts";
import { useScanSourceMutations, useScanSources } from "../lib/queries.ts";
import type { ScanSourceDto } from "../lib/types.ts";

const TYPE_LABEL: Record<ScanSourceDto["type"], string> = {
  greenhouse_board: "Greenhouse",
  lever_board: "Lever",
  ashby_board: "Ashby",
  linkedin_search: "LinkedIn search",
};

/** A readable name for a source: the board slug, or a LinkedIn search's keywords and location. */
function sourceName(source: ScanSourceDto): string {
  if (source.label) return source.label;
  if (source.type !== "linkedin_search") return source.board;
  const params = new URL(source.board).searchParams;
  return [params.get("keywords"), params.get("location")].filter(Boolean).join(" · ") || "LinkedIn search";
}

/** Company job boards scanned on a schedule; new matching jobs land on the Jobs page, strong matches queued. */
export function SourcesPage() {
  const sources = useScanSources();
  const { add } = useScanSourceMutations();
  const [url, setUrl] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate(url.trim(), { onSuccess: () => setUrl("") });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sources"
        description="Company job boards to watch. New jobs are scored against your preferences; strong matches are queued, up to your daily cap."
      />
      <Card title="Add a job board">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1">
            <Field label="Greenhouse, Lever or Ashby board link, or a LinkedIn job search (if turned on in Settings)">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://jobs.lever.co/company" />
            </Field>
          </div>
          <Button type="submit" variant="primary" disabled={!url.trim()} busy={add.isPending}>
            Add and scan
          </Button>
        </form>
        {add.error && (
          <div className="mt-2">
            <Alert tone="danger">{errorMessage(add.error)}</Alert>
          </div>
        )}
      </Card>

      {!sources.data ? (
        <Spinner />
      ) : sources.data.length === 0 ? (
        <EmptyState>No boards yet. Paste a company's careers board link above.</EmptyState>
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {sources.data.map((source) => (
              <SourceRow key={source.id} source={source} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function SourceRow({ source }: { source: ScanSourceDto }) {
  const { update, run, remove } = useScanSourceMutations();
  const result = source.lastResult;
  const error = run.error ?? update.error ?? remove.error;
  return (
    <li className="flex flex-wrap items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{sourceName(source)}</span>
          <Badge>{TYPE_LABEL[source.type]}</Badge>
          {!source.enabled && <Badge tone="warning">paused</Badge>}
        </div>
        <p className="text-sm text-muted">
          {result?.error
            ? // Without a completed run the error is a "not yet" (e.g. the browser is closed); it retries by itself.
              `${source.lastRunAt ? "Last scan failed" : "Waiting to scan"}: ${result.error}`
            : !source.lastRunAt
              ? "Not scanned yet"
              : `Last scan ${new Date(source.lastRunAt).toLocaleString()}: ${result?.found ?? 0} open, ${result?.added ?? 0} new, ${result?.queued ?? 0} queued, ${result?.filtered ?? 0} filtered out`}
        </p>
        {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Scan every"
          value={source.intervalHours}
          onChange={(e) => update.mutate({ id: source.id, intervalHours: Number(e.target.value) })}
        >
          {[6, 12, 24, 72, 168]
            .filter((h) => source.type !== "linkedin_search" || h >= 12)
            .map((h) => (
              <option key={h} value={h}>
                every {h < 24 ? `${h} h` : `${h / 24} d`}
              </option>
            ))}
        </Select>
        <Checkbox
          label="On"
          checked={source.enabled}
          onChange={(e) => update.mutate({ id: source.id, enabled: e.target.checked })}
        />
        <Button onClick={() => run.mutate(source.id)} busy={run.isPending} aria-label="Scan now">
          <Play className="size-4" /> Scan now
        </Button>
        <Button variant="ghost" onClick={() => remove.mutate(source.id)} aria-label={`Remove ${source.board}`}>
          <Trash2 className="size-4" />
        </Button>
      </div>
    </li>
  );
}
