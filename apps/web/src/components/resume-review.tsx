import { Lock } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../lib/api.ts";
import { itemSections } from "../lib/item-fields.ts";
import { useApplyImport } from "../lib/queries.ts";
import type { ImportSelection, ItemKind, ParseResponse, ProfileField } from "../lib/types.ts";
import { Alert, Badge, Button, Checkbox } from "./ui.tsx";

const FIELD_LABELS: Partial<Record<ProfileField, string>> = {
  firstName: "First name",
  middleName: "Middle name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  headline: "Headline",
  summary: "Summary",
  address: "Address",
  links: "Links",
};

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") {
    return (
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== null && !(Array.isArray(v) && v.length === 0))
        .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.length : v}`)
        .join(", ") || "—"
    );
  }
  return String(value);
}

/**
 * Review screen for a parsed resume. Nothing is saved until the user applies; manual edits and existing entries
 * are unticked by default.
 */
export function ResumeReview({ parsed, onApplied }: { parsed: ParseResponse; onApplied?: () => void }) {
  const [selection, setSelection] = useState<ImportSelection>(parsed.defaultSelection);
  const apply = useApplyImport();
  const { plan } = parsed;
  const kinds = (Object.keys(plan.items) as ItemKind[]).filter((k) => plan.items[k].length > 0);

  const toggleField = (field: ProfileField, on: boolean) =>
    setSelection({
      ...selection,
      profileFields: on ? [...selection.profileFields, field] : selection.profileFields.filter((f) => f !== field),
    });
  const toggleItem = (kind: ItemKind, index: number, on: boolean) => {
    const current = selection.items[kind] ?? [];
    setSelection({
      ...selection,
      items: { ...selection.items, [kind]: on ? [...current, index] : current.filter((i) => i !== index) },
    });
  };

  if (apply.isSuccess) {
    return (
      <Alert tone="success">
        Imported {apply.data.changedFields.length} profile fields and {apply.data.createdItems} entries.
      </Alert>
    );
  }

  return (
    <div className="space-y-4">
      {parsed.warning && <Alert tone="warning">{parsed.warning}</Alert>}
      {parsed.method === "heuristic" && !parsed.warning && (
        <Alert tone="warning">
          No LLM is connected, so only contact details were found. Connect an LLM in Settings and parse again, or ask
          your MCP client to "import my resume".
        </Alert>
      )}
      {parsed.method === "llm" && <p className="text-sm text-muted">Parsed with {parsed.llmConnection?.name}.</p>}

      {plan.profile.length > 0 && (
        <div>
          <h3 className="mb-2 font-medium">Profile</h3>
          <ul className="divide-y divide-border rounded-md border border-border">
            {plan.profile.map((p) => (
              <li key={p.field} className="flex items-start gap-3 p-3 text-sm">
                <div className="w-36 shrink-0">
                  <Checkbox
                    label={<span className="font-medium">{FIELD_LABELS[p.field] ?? p.field}</span>}
                    checked={selection.profileFields.includes(p.field)}
                    onChange={(e) => toggleField(p.field, e.target.checked)}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-muted line-through">{show(p.current)}</p>
                  <p>{show(p.proposed)}</p>
                </div>
                {p.locked && (
                  <Badge tone="warning">
                    <Lock className="inline size-3" /> edited by you
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {kinds.map((kind) => (
        <div key={kind}>
          <h3 className="mb-2 font-medium">{itemSections[kind].title}</h3>
          <ul className="divide-y divide-border rounded-md border border-border">
            {plan.items[kind].map((item) => {
              const [primary, secondary] = itemSections[kind].summary(item.data);
              return (
                <li key={item.index} className="flex items-start gap-3 p-3 text-sm">
                  <Checkbox
                    label={
                      <span>
                        <span className="font-medium">{primary}</span>
                        {secondary && <span className="text-muted"> · {secondary}</span>}
                      </span>
                    }
                    checked={(selection.items[kind] ?? []).includes(item.index)}
                    onChange={(e) => toggleItem(kind, item.index, e.target.checked)}
                  />
                  {item.duplicateOf && <Badge>already in profile</Badge>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {plan.profile.length === 0 && kinds.length === 0 && (
        <Alert>Nothing new found — your profile already has everything from this resume.</Alert>
      )}
      {apply.error && <Alert tone="danger">{errorMessage(apply.error)}</Alert>}
      <Button
        variant="primary"
        busy={apply.isPending}
        onClick={() => apply.mutate({ import: parsed.import, selection }, { onSuccess: () => onApplied?.() })}
      >
        Import selected
      </Button>
    </div>
  );
}
