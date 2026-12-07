import type { Profile } from "@aja/core/schemas";
import { Lock, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { type FieldDef, FieldForm } from "../components/field-form.tsx";
import { ItemSection } from "../components/item-section.tsx";
import { Alert, Badge, Button, Card, Checkbox, Field, Input, PageHeader, Spinner } from "../components/ui.tsx";
import { errorMessage } from "../lib/api.ts";
import { useProfile, useUpdateProfile } from "../lib/queries.ts";
import type { ProfileField } from "../lib/types.ts";

const personal: FieldDef[] = [
  { name: "firstName", label: "First name", type: "text" },
  { name: "lastName", label: "Last name", type: "text" },
  { name: "middleName", label: "Middle name", type: "text" },
  { name: "preferredName", label: "Preferred name", type: "text" },
  { name: "pronouns", label: "Pronouns", type: "text" },
  { name: "email", label: "Email", type: "email" },
  { name: "phone", label: "Phone", type: "text" },
  { name: "headline", label: "Headline", type: "text", hint: "e.g. Senior Backend Engineer" },
  { name: "summary", label: "Summary", type: "textarea" },
];

const address: FieldDef[] = [
  { name: "line1", label: "Address line 1", type: "text", wide: true },
  { name: "line2", label: "Address line 2", type: "text", wide: true },
  { name: "city", label: "City", type: "text" },
  { name: "region", label: "State / region", type: "text" },
  { name: "postalCode", label: "Postal code", type: "text" },
  { name: "country", label: "Country", type: "text" },
];

const links: FieldDef[] = [
  { name: "linkedin", label: "LinkedIn", type: "url" },
  { name: "github", label: "GitHub", type: "url" },
  { name: "website", label: "Website", type: "url" },
  { name: "portfolio", label: "Portfolio", type: "url" },
];

const availability: FieldDef[] = [
  { name: "noticePeriod", label: "Notice period", type: "text", hint: "e.g. 2 weeks" },
  { name: "earliestStartDate", label: "Earliest start date", type: "date" },
  {
    name: "willingToRelocate",
    label: "Willing to relocate",
    type: "select",
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ],
  },
  { name: "salaryMin", label: "Expected salary (min)", type: "number" },
  { name: "salaryMax", label: "Expected salary (max)", type: "number" },
  { name: "salaryCurrency", label: "Currency", type: "text", hint: "ISO code, e.g. USD" },
  {
    name: "salaryPeriod",
    label: "Per",
    type: "select",
    options: [
      { value: "year", label: "Year" },
      { value: "month", label: "Month" },
      { value: "hour", label: "Hour" },
    ],
  },
];

function LockedNote({ fields, locked }: { fields: ProfileField[]; locked: ProfileField[] }) {
  if (!fields.some((f) => locked.includes(f))) return null;
  return (
    <p className="mb-3 flex items-center gap-1 text-xs text-muted">
      <Lock className="size-3" /> Edited by hand — resume imports won't overwrite these without asking.
    </p>
  );
}

export function ProfilePage() {
  const { data, isLoading } = useProfile();
  const update = useUpdateProfile();
  if (isLoading || !data) return <Spinner />;
  const { profile, lockedFields } = data;
  const save = (patch: Partial<Profile>) => update.mutate(patch);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        description="Everything here is used to fill applications. Changes apply immediately, including to the LLM."
      />
      {update.error && <Alert tone="danger">{errorMessage(update.error)}</Alert>}

      <Card title="Personal & contact">
        <LockedNote fields={personal.map((f) => f.name as ProfileField)} locked={lockedFields} />
        <FieldForm
          key={data.updatedAt ?? "new"}
          fields={personal}
          initial={profile}
          busy={update.isPending}
          onSubmit={(values) => save(values as Partial<Profile>)}
        />
      </Card>

      <Card title="Address">
        <FieldForm
          key={`address-${data.updatedAt}`}
          fields={address}
          initial={profile.address}
          busy={update.isPending}
          onSubmit={(values) => save({ address: values as Profile["address"] })}
        />
      </Card>

      <Card title="Links">
        <FieldForm
          key={`links-${data.updatedAt}`}
          fields={links}
          initial={profile.links}
          busy={update.isPending}
          onSubmit={(values) => save({ links: { ...(values as Profile["links"]), other: profile.links.other } })}
        />
      </Card>

      <WorkAuthorization
        key={`auth-${data.updatedAt}`}
        value={profile.workAuthorization}
        busy={update.isPending}
        onSave={(workAuthorization) => save({ workAuthorization })}
      />

      <Card title="Availability & compensation">
        <FieldForm
          key={`avail-${data.updatedAt}`}
          fields={availability}
          initial={{
            noticePeriod: profile.noticePeriod,
            earliestStartDate: profile.earliestStartDate,
            willingToRelocate: profile.willingToRelocate === null ? null : profile.willingToRelocate ? "yes" : "no",
            salaryMin: profile.salaryExpectation?.min,
            salaryMax: profile.salaryExpectation?.max,
            salaryCurrency: profile.salaryExpectation?.currency ?? "USD",
            salaryPeriod: profile.salaryExpectation?.period ?? "year",
          }}
          busy={update.isPending}
          onSubmit={(v) => {
            const hasSalary = v.salaryMin !== null || v.salaryMax !== null;
            save({
              noticePeriod: v.noticePeriod as string | null,
              earliestStartDate: v.earliestStartDate as string | null,
              willingToRelocate: v.willingToRelocate === null ? null : v.willingToRelocate === "yes",
              salaryExpectation: hasSalary
                ? {
                    min: v.salaryMin as number | null,
                    max: v.salaryMax as number | null,
                    currency: ((v.salaryCurrency as string | null) ?? "USD").toUpperCase(),
                    period: (v.salaryPeriod as "year" | "month" | "hour" | null) ?? "year",
                  }
                : null,
            });
          }}
        />
      </Card>

      <ItemSection kind="experience" />
      <ItemSection kind="education" />
      <ItemSection kind="skill" />
      <ItemSection kind="project" />
      <ItemSection kind="certification" />
      <ItemSection kind="language" />
    </div>
  );
}

type WorkAuth = Profile["workAuthorization"][number];

export function WorkAuthorization({
  value,
  busy,
  onSave,
}: {
  value: WorkAuth[];
  busy: boolean;
  onSave: (value: WorkAuth[]) => void;
}) {
  // Local ids give rows stable React keys while they are being edited; they are not saved.
  const [rows, setRows] = useState(() => value.map((v) => ({ ...v, key: crypto.randomUUID() })));
  const set = (i: number, patch: Partial<WorkAuth>) => setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  return (
    <Card
      title="Work authorization"
      actions={
        <Button
          onClick={() =>
            setRows([
              ...rows,
              { key: crypto.randomUUID(), country: "", authorized: true, requiresSponsorship: false, status: null },
            ])
          }
        >
          <Plus className="size-4" /> Add country
        </Button>
      }
    >
      <p className="mb-3 text-sm text-muted">Used for "Are you authorized to work in…" and sponsorship questions.</p>
      <div className="space-y-3">
        {rows.map((row, i) => (
          <div
            key={row.key}
            className="grid items-end gap-3 rounded-md border border-border p-3 sm:grid-cols-[1fr_1fr_auto_auto_auto]"
          >
            <Field label="Country">
              <Input value={row.country} required onChange={(e) => set(i, { country: e.target.value })} />
            </Field>
            <Field label="Status" hint="e.g. Citizen, Green card, H-1B">
              <Input value={row.status ?? ""} onChange={(e) => set(i, { status: e.target.value || null })} />
            </Field>
            <Checkbox
              label="Authorized"
              checked={row.authorized}
              onChange={(e) => set(i, { authorized: e.target.checked })}
            />
            <Checkbox
              label="Needs sponsorship"
              checked={row.requiresSponsorship}
              onChange={(e) => set(i, { requiresSponsorship: e.target.checked })}
            />
            <Button variant="ghost" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              <Trash2 className="size-4 text-danger" />
            </Button>
          </div>
        ))}
        {rows.length === 0 && <Badge>No countries yet</Badge>}
      </div>
      <Button
        className="mt-3"
        variant="primary"
        busy={busy}
        disabled={rows.some((r) => !r.country.trim())}
        onClick={() => onSave(rows.map(({ key: _key, ...r }) => ({ ...r, country: r.country.trim() })))}
      >
        Save
      </Button>
    </Card>
  );
}
