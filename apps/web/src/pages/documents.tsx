import { Download, FileText, Star, Trash2, Wand2 } from "lucide-react";
import { useState } from "react";
import { ResumeReview } from "../components/resume-review.tsx";
import { ResumeUpload } from "../components/resume-upload.tsx";
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui.tsx";
import { errorMessage } from "../lib/api.ts";
import { useDocumentMutations, useDocuments, useParseResume } from "../lib/queries.ts";
import type { ParseResponse } from "../lib/types.ts";

const formatSize = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

export function DocumentsPage() {
  const { data: documents, isLoading } = useDocuments();
  const { setDefault, remove } = useDocumentMutations();
  const parse = useParseResume();
  const [review, setReview] = useState<{ id: string; parsed: ParseResponse } | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        description="Resumes and other files attached to applications. The default resume is uploaded unless you choose another."
      />
      <Card title="Upload a resume">
        <ResumeUpload />
      </Card>
      <Card title="Your files">
        {isLoading && <Spinner />}
        {documents?.length === 0 && <EmptyState>No documents yet.</EmptyState>}
        {parse.error && <Alert tone="danger">{errorMessage(parse.error)}</Alert>}
        <ul className="divide-y divide-border">
          {documents?.map((doc) => (
            <li key={doc.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <FileText className="size-5 text-muted" />
                  <div>
                    <p className="font-medium">{doc.filename}</p>
                    <p className="text-xs text-muted">
                      {doc.kind.replace("_", " ")} · {formatSize(doc.sizeBytes)} ·{" "}
                      {new Date(doc.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  {doc.isDefault && <Badge tone="accent">default</Badge>}
                </div>
                <div className="flex gap-1">
                  {doc.kind === "resume" && (
                    <Button
                      busy={parse.isPending && parse.variables === doc.id}
                      onClick={() => parse.mutate(doc.id, { onSuccess: (parsed) => setReview({ id: doc.id, parsed }) })}
                    >
                      <Wand2 className="size-4" /> Import into profile
                    </Button>
                  )}
                  {!doc.isDefault && (
                    <Button variant="ghost" onClick={() => setDefault.mutate(doc.id)}>
                      <Star className="size-4" /> Make default
                    </Button>
                  )}
                  <a
                    className="inline-flex items-center rounded-md px-2 hover:bg-bg"
                    href={`/api/documents/${doc.id}/file`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open"
                  >
                    <Download className="size-4" />
                  </a>
                  <Button
                    variant="ghost"
                    aria-label="Delete"
                    onClick={() => {
                      if (confirm(`Delete ${doc.filename}?`)) remove.mutate(doc.id);
                    }}
                  >
                    <Trash2 className="size-4 text-danger" />
                  </Button>
                </div>
              </div>
              {review?.id === doc.id && (
                <div className="mt-4">
                  <ResumeReview parsed={review.parsed} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
