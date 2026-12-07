import { type FormEvent, useState } from "react";
import { Button, Checkbox, Field, Input, Select, Textarea } from "./ui.tsx";

/** Declarative field description for simple object forms (profile list items, answers, …). */
export interface FieldDef {
  name: string;
  label: string;
  type: "text" | "textarea" | "lines" | "number" | "checkbox" | "select" | "date" | "email" | "url";
  required?: boolean;
  options?: { value: string; label: string }[];
  hint?: string;
  /** Grid span on wide screens. */
  wide?: boolean;
}

type Values = Record<string, unknown>;

/** Turns stored values into form strings. */
export function toFormValues(fields: FieldDef[], data: Values = {}): Record<string, string | boolean> {
  return Object.fromEntries(
    fields.map((f) => {
      const v = data[f.name];
      if (f.type === "checkbox") return [f.name, Boolean(v)];
      if (f.type === "lines") return [f.name, Array.isArray(v) ? v.join("\n") : ""];
      return [f.name, v === null || v === undefined ? "" : String(v)];
    }),
  );
}

/** Turns form strings back into API values: blanks become null, lines become arrays, numbers are parsed. */
export function fromFormValues(fields: FieldDef[], values: Record<string, string | boolean>): Values {
  return Object.fromEntries(
    fields.map((f) => {
      const v = values[f.name];
      if (f.type === "checkbox") return [f.name, Boolean(v)];
      const s = typeof v === "string" ? v.trim() : "";
      if (f.type === "lines")
        return [
          f.name,
          s
            ? s
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
            : [],
        ];
      if (f.type === "number") return [f.name, s === "" ? null : Number(s)];
      return [f.name, s === "" ? null : s];
    }),
  );
}

export function FieldInput({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: string | boolean;
  onChange: (value: string | boolean) => void;
}) {
  const common = { required: field.required, name: field.name };
  switch (field.type) {
    case "checkbox":
      return <Checkbox label={field.label} checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />;
    case "textarea":
    case "lines":
      return (
        <Textarea
          {...common}
          value={String(value)}
          placeholder={field.type === "lines" ? "One per line" : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "select":
      return (
        <Select {...common} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {!field.required && <option value="">—</option>}
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      );
    case "date":
      return (
        <Input
          {...common}
          value={String(value)}
          placeholder="YYYY-MM"
          pattern="\d{4}(-\d{2}(-\d{2})?)?"
          onChange={(e) => onChange(e.target.value)}
        />
      );
    default:
      return (
        <Input
          {...common}
          type={field.type === "number" ? "number" : field.type}
          step={field.type === "number" ? "any" : undefined}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

export function FieldForm({
  fields,
  initial,
  submitLabel = "Save",
  busy,
  onSubmit,
  onCancel,
}: {
  fields: FieldDef[];
  initial?: Values;
  submitLabel?: string;
  busy?: boolean;
  onSubmit: (values: Values) => void;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState(() => toFormValues(fields, initial));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(fromFormValues(fields, values));
  };
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) =>
        f.type === "checkbox" ? (
          <div key={f.name} className="flex items-end sm:col-span-1">
            <FieldInput
              field={f}
              value={values[f.name] ?? false}
              onChange={(v) => setValues({ ...values, [f.name]: v })}
            />
          </div>
        ) : (
          <Field
            key={f.name}
            label={f.required ? `${f.label} *` : f.label}
            hint={f.hint}
            className={f.wide || f.type === "textarea" || f.type === "lines" ? "sm:col-span-2" : undefined}
          >
            <FieldInput
              field={f}
              value={values[f.name] ?? ""}
              onChange={(v) => setValues({ ...values, [f.name]: v })}
            />
          </Field>
        ),
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" busy={busy}>
          {submitLabel}
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
