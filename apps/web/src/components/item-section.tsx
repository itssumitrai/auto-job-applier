import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../lib/api.ts";
import { itemSections } from "../lib/item-fields.ts";
import { useItemMutations, useItems } from "../lib/queries.ts";
import type { ItemKind } from "../lib/types.ts";
import { FieldForm } from "./field-form.tsx";
import { Alert, Button, Card, EmptyState, Spinner } from "./ui.tsx";

/** Editable, orderable list for one profile section (experience, education, …). */
export function ItemSection({ kind }: { kind: ItemKind }) {
  const section = itemSections[kind];
  const { data: items, isLoading } = useItems(kind);
  const { create, update, remove, reorder } = useItemMutations(kind);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const error = create.error ?? update.error ?? remove.error;

  const move = (index: number, delta: number) => {
    if (!items) return;
    const ids = items.map((i) => i.id);
    const [id] = ids.splice(index, 1);
    if (id) ids.splice(index + delta, 0, id);
    reorder.mutate(ids);
  };

  return (
    <Card
      title={section.title}
      actions={
        editing === null && (
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Add {section.singular}
          </Button>
        )
      }
    >
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      {isLoading && <Spinner />}
      {editing === "new" && (
        <div className="mb-4 rounded-md border border-border p-3">
          <FieldForm
            fields={section.fields}
            busy={create.isPending}
            submitLabel={`Add ${section.singular}`}
            onCancel={() => setEditing(null)}
            onSubmit={(data) => create.mutate(data, { onSuccess: () => setEditing(null) })}
          />
        </div>
      )}
      {items?.length === 0 && editing !== "new" && <EmptyState>No {section.title.toLowerCase()} yet.</EmptyState>}
      <ul className="divide-y divide-border">
        {items?.map((item, index) => {
          const [primary, secondary] = section.summary(item.data as Record<string, unknown>);
          return (
            <li key={item.id} className="py-3">
              {editing === item.id ? (
                <FieldForm
                  fields={section.fields}
                  initial={item.data as Record<string, unknown>}
                  busy={update.isPending}
                  onCancel={() => setEditing(null)}
                  onSubmit={(data) => update.mutate({ id: item.id, data }, { onSuccess: () => setEditing(null) })}
                />
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{primary}</p>
                    {secondary && <p className="text-sm text-muted">{secondary}</p>}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label="Move down"
                      disabled={index === items.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button variant="ghost" aria-label="Edit" onClick={() => setEditing(item.id)}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label="Delete"
                      onClick={() => {
                        if (confirm(`Delete this ${section.singular}?`)) remove.mutate(item.id);
                      }}
                    >
                      <Trash2 className="size-4 text-danger" />
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
