import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { errorMessage } from "../lib/api.ts";
import { useDocumentMutations, useParseResume } from "../lib/queries.ts";
import type { ParseResponse } from "../lib/types.ts";
import { ResumeReview } from "./resume-review.tsx";
import { Alert, Button } from "./ui.tsx";

export const ACCEPT =
  ".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain";

/** Upload a resume, parse it, and show the review screen. */
export function ResumeUpload({ onApplied }: { onApplied?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { upload } = useDocumentMutations();
  const parse = useParseResume();
  const [parsed, setParsed] = useState<ParseResponse | null>(null);
  const [dragging, setDragging] = useState(false);

  const handle = (file: File | undefined) => {
    if (!file) return;
    setParsed(null);
    upload.mutate({ file, kind: "resume" }, { onSuccess: (doc) => parse.mutate(doc.id, { onSuccess: setParsed }) });
  };

  const busy = upload.isPending || parse.isPending;
  const error = upload.error ?? parse.error;

  return (
    <div className="space-y-4">
      {!parsed && (
        // biome-ignore lint/a11y/noStaticElementInteractions: drop zone; the button inside is the accessible control
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handle(e.dataTransfer.files[0]);
          }}
          className={`flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-8 text-center ${dragging ? "border-accent bg-accent/5" : "border-border"}`}
        >
          <Upload className="size-8 text-muted" />
          <p className="text-sm text-muted">Drop your resume here (PDF, DOCX or TXT, up to 10 MB)</p>
          <Button variant="primary" busy={busy} onClick={() => input.current?.click()}>
            {upload.isPending ? "Uploading…" : parse.isPending ? "Reading resume…" : "Choose file"}
          </Button>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => handle(e.target.files?.[0])}
          />
        </div>
      )}
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      {parsed && <ResumeReview parsed={parsed} onApplied={onApplied} />}
    </div>
  );
}
