import { Upload } from "lucide-react";
import { type ChangeEvent, type FormEvent, useState } from "react";
import { errorMessage } from "../lib/api.ts";
import { useImportLinks } from "../lib/queries.ts";
import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from "./ui.tsx";

const URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi;

/** Paste one link, a list, or import a .txt/.csv/bookmarks file. Calls `onStarted` with the new batch id. */
export function AddLinks({ onStarted }: { onStarted: (batchId: string) => void }) {
  const [text, setText] = useState("");
  const [label, setLabel] = useState("");
  const [priority, setPriority] = useState("0");
  const [queue, setQueue] = useState(false);
  const importLinks = useImportLinks();
  const count = new Set(text.match(URL_PATTERN) ?? []).size;

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setText((current) => (current ? `${current}\n${content}` : content));
    if (!label) setLabel(file.name.replace(/\.[^.]+$/, ""));
    event.target.value = "";
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    importLinks.mutate(
      { text, label: label.trim() || undefined, priority: Number(priority), queue },
      {
        onSuccess: (batch) => {
          setText("");
          setLabel("");
          onStarted(batch.id);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field
        label="Job links"
        hint="One link, or many: one per line, a pasted email or spreadsheet column. Tracking parameters are removed and duplicates detected."
      >
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="https://job-boards.greenhouse.io/acme/jobs/123"
          className="min-h-28 font-mono text-xs"
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Label (optional)">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Referrals – Dec" />
        </Field>
        <Field label="Priority">
          <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="5">High</option>
            <option value="0">Normal</option>
            <option value="-5">Low</option>
          </Select>
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox label="Queue when ready" checked={queue} onChange={(e) => setQueue(e.target.checked)} />
        </div>
      </div>
      {importLinks.error && <Alert tone="danger">{errorMessage(importLinks.error)}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" busy={importLinks.isPending} disabled={count === 0}>
          Add {count > 1 ? `${count} links` : "link"}
        </Button>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-bg">
          <Upload className="size-4" /> Import file
          <input type="file" accept=".txt,.csv,.html,.htm" className="sr-only" onChange={onFile} />
        </label>
        <span className="text-xs text-muted">.txt, .csv or a bookmarks export</span>
      </div>
    </form>
  );
}
