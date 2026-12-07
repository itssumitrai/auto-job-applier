import { CheckCircle2, CircleAlert, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { errorMessage } from "../lib/api.ts";
import { useLlmConnections, useLlmMutations, useProviders } from "../lib/queries.ts";
import type { ConnectionTestDto } from "../lib/types.ts";
import { Alert, Badge, Button, EmptyState, Field, Input, Select, Spinner } from "./ui.tsx";

/** Add an LLM: cloud provider with a key, or a local model server. The key goes straight to the OS keychain. */
export function LlmConnectionForm({ onCreated, onCancel }: { onCreated?: () => void; onCancel?: () => void }) {
  const { data: providers } = useProviders();
  const { create, test, listModels } = useLlmMutations();
  const [provider, setProvider] = useState("anthropic");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [testResult, setTestResult] = useState<ConnectionTestDto["result"] | null>(null);
  const info = providers?.[provider];

  const config = () => ({
    provider,
    baseUrl: baseUrl.trim() || info?.defaultBaseUrl || null,
    apiKey: apiKey.trim() || null,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTestResult(null);
    create.mutate(
      { ...config(), model: model.trim() },
      {
        onSuccess: (connection) =>
          test.mutate(connection.id, {
            onSuccess: ({ result }) => {
              setTestResult(result);
              if (result.ok) onCreated?.();
            },
          }),
      },
    );
  };

  if (!providers) return <Spinner />;
  const error = create.error ?? test.error;

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Provider">
        <Select
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value);
            setBaseUrl("");
            listModels.reset();
          }}
        >
          {Object.entries(providers).map(([id, p]) => (
            <option key={id} value={id}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>
      {info && info.apiKey !== "none" && (
        <Field
          label={info.apiKey === "required" ? "API key *" : "API key"}
          hint="Stored in your OS keychain, never shown again."
        >
          <Input
            type="password"
            autoComplete="off"
            required={info.apiKey === "required"}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
      )}
      {info && (info.defaultBaseUrl !== null || provider === "openai_compatible") && (
        <Field label={provider === "openai_compatible" ? "Base URL *" : "Base URL"} className="sm:col-span-2">
          <Input
            type="url"
            required={provider === "openai_compatible"}
            placeholder={info.defaultBaseUrl ?? "https://…/v1"}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
        </Field>
      )}
      <Field
        label="Model *"
        className="sm:col-span-2"
        hint={listModels.error ? errorMessage(listModels.error) : undefined}
      >
        <div className="flex gap-2">
          <Input required list="llm-models" value={model} onChange={(e) => setModel(e.target.value)} />
          <Button busy={listModels.isPending} onClick={() => listModels.mutate(config())}>
            Load models
          </Button>
        </div>
        <datalist id="llm-models">
          {listModels.data?.models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Field>
      {error && (
        <div className="sm:col-span-2">
          <Alert tone="danger">{errorMessage(error)}</Alert>
        </div>
      )}
      {testResult && !testResult.ok && (
        <div className="sm:col-span-2">
          <Alert tone="warning">
            Saved, but the test failed: {testResult.error ?? "the model did not return valid structured output"}. You
            can fix it in Settings or try another model.
          </Alert>
        </div>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" busy={create.isPending || test.isPending}>
          {test.isPending ? "Testing…" : "Connect & test"}
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

export function LlmConnectionsList() {
  const { data: connections, isLoading } = useLlmConnections();
  const { test, setDefault, remove } = useLlmMutations();
  const [adding, setAdding] = useState(false);
  const [results, setResults] = useState<Record<string, ConnectionTestDto["result"]>>({});

  return (
    <div className="space-y-4">
      {isLoading && <Spinner />}
      {connections?.length === 0 && !adding && (
        <EmptyState>
          No LLM connected. Resume parsing will only find contact details, but your MCP client can still do everything.
        </EmptyState>
      )}
      <ul className="divide-y divide-border">
        {connections?.map((c) => {
          const result = results[c.id];
          return (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="flex items-center gap-2 font-medium">
                  {c.name} {c.isDefault && <Badge tone="accent">default</Badge>}
                </p>
                <p className="flex items-center gap-1 text-xs text-muted">
                  {c.lastTestOk === true && <CheckCircle2 className="size-3 text-success" />}
                  {c.lastTestOk === false && <CircleAlert className="size-3 text-danger" />}
                  {c.lastTestedAt ? `Tested ${new Date(c.lastTestedAt).toLocaleString()}` : "Not tested"}
                  {result?.error && ` · ${result.error}`}
                  {result?.ok && ` · ${result.latencyMs} ms`}
                </p>
              </div>
              <div className="flex gap-1">
                <Button
                  busy={test.isPending && test.variables === c.id}
                  onClick={() => test.mutate(c.id, { onSuccess: (r) => setResults({ ...results, [c.id]: r.result }) })}
                >
                  Test
                </Button>
                {!c.isDefault && <Button onClick={() => setDefault.mutate(c.id)}>Make default</Button>}
                <Button
                  variant="ghost"
                  aria-label="Remove"
                  onClick={() => {
                    if (confirm(`Remove ${c.name}?`)) remove.mutate(c.id);
                  }}
                >
                  <Trash2 className="size-4 text-danger" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {adding ? (
        <div className="rounded-md border border-border p-3">
          <LlmConnectionForm onCreated={() => setAdding(false)} onCancel={() => setAdding(false)} />
        </div>
      ) : (
        <Button onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Add connection
        </Button>
      )}
    </div>
  );
}
