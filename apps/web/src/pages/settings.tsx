import type { AppSettings, Eeo, Preferences } from "@aja/core/schemas";
import { ExtensionPairing } from "../components/extension-pairing.tsx";
import { type FieldDef, FieldForm } from "../components/field-form.tsx";
import { LlmConnectionsList } from "../components/llm-connections.tsx";
import { McpSetupPanel } from "../components/mcp-setup.tsx";
import { Alert, Card, Checkbox, Field, PageHeader, Select, Spinner } from "../components/ui.tsx";
import { errorMessage } from "../lib/api.ts";
import { useAppSettings, useEeo, usePreferences } from "../lib/queries.ts";

const WORKPLACE = ["remote", "hybrid", "onsite"] as const;
const SENIORITY = ["intern", "junior", "mid", "senior", "staff", "principal", "manager", "director"] as const;

const preferenceFields: FieldDef[] = [
  { name: "targetTitles", label: "Target job titles", type: "lines" },
  { name: "keywords", label: "Keywords to look for", type: "lines" },
  { name: "excludeKeywords", label: "Exclude keywords", type: "lines" },
  { name: "excludeCompanies", label: "Exclude companies", type: "lines" },
  { name: "locations", label: "Locations", type: "lines" },
  { name: "minSalary", label: "Minimum salary", type: "number" },
  { name: "salaryCurrency", label: "Currency", type: "text" },
  { name: "dailyApplicationCap", label: "Max applications per day", type: "number" },
];

function MultiToggle<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[];
  value: T[];
  onChange: (value: T[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-4">
      {options.map((o) => (
        <Checkbox
          key={o}
          label={o}
          checked={value.includes(o)}
          onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((v) => v !== o))}
        />
      ))}
    </div>
  );
}

function PreferencesCard() {
  const { query, update } = usePreferences();
  if (!query.data) return <Spinner />;
  const prefs = query.data;
  return (
    <Card title="Job preferences">
      {update.error && <Alert tone="danger">{errorMessage(update.error)}</Alert>}
      <div className="mb-4 space-y-3">
        <div>
          <p className="mb-1 text-sm font-medium">Workplace</p>
          <MultiToggle
            options={WORKPLACE}
            value={prefs.workplaceTypes}
            onChange={(workplaceTypes) => update.mutate({ workplaceTypes })}
          />
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Seniority</p>
          <MultiToggle
            options={SENIORITY}
            value={prefs.seniority}
            onChange={(seniority) => update.mutate({ seniority })}
          />
        </div>
      </div>
      <FieldForm
        key={JSON.stringify(prefs)}
        fields={preferenceFields}
        initial={prefs}
        busy={update.isPending}
        onSubmit={(v) =>
          update.mutate({
            ...(v as Partial<Preferences>),
            salaryCurrency: (v.salaryCurrency as string | null) ?? "USD",
            dailyApplicationCap: (v.dailyApplicationCap as number | null) ?? 25,
          })
        }
      />
    </Card>
  );
}

const eeoFields: FieldDef[] = [
  { name: "gender", label: "Gender", type: "text" },
  { name: "raceEthnicity", label: "Race / ethnicity", type: "lines" },
  { name: "veteranStatus", label: "Veteran status", type: "text" },
  { name: "disabilityStatus", label: "Disability status", type: "text" },
  { name: "sexualOrientation", label: "Sexual orientation", type: "text" },
  { name: "transgender", label: "Transgender", type: "text" },
];

export function EeoCard() {
  const { query, update } = useEeo();
  if (!query.data) return <Spinner />;
  const eeo = query.data;
  return (
    <Card title="Voluntary self-identification (EEO)">
      <p className="mb-3 text-sm text-muted">
        Optional. When off, forms get "decline to answer". When on, these answers are used as written.
      </p>
      <Checkbox
        label="Use my answers on EEO questions"
        checked={eeo.optIn}
        onChange={(e) => update.mutate({ optIn: e.target.checked })}
      />
      {eeo.optIn && (
        <div className="mt-4">
          <FieldForm
            key={JSON.stringify(eeo)}
            fields={eeoFields}
            initial={eeo}
            busy={update.isPending}
            onSubmit={(v) => update.mutate(v as Partial<Eeo>)}
          />
        </div>
      )}
    </Card>
  );
}

function AppSettingsCard() {
  const { query, update } = useAppSettings();
  if (!query.data) return <Spinner />;
  const settings: AppSettings = query.data;
  return (
    <Card title="Applying">
      <div className="space-y-3">
        <Alert>Every submission waits for your confirmation in the browser extension. This can't be turned off.</Alert>
        <Checkbox
          label="Dry run — fill forms but never submit (for testing)"
          checked={settings.dryRun}
          onChange={(e) => update.mutate({ dryRun: e.target.checked })}
        />
      </div>
    </Card>
  );
}

/** Opt-in only: reading LinkedIn automatically is against its User Agreement, so the user decides knowingly. */
function LinkedInCard() {
  const { query, update } = useAppSettings();
  if (!query.data) return <Spinner />;
  const settings: AppSettings = query.data;
  return (
    <Card title="LinkedIn scanning">
      <div className="space-y-3">
        <Alert tone="warning">
          LinkedIn's User Agreement doesn't allow automated reading of its pages, and LinkedIn can restrict accounts
          that do it. When on, the extension reads your saved searches in your own signed-in Chrome: in background tabs,
          slowly, a few pages at a time, at most twice a day per search. It never applies, messages or clicks anything
          on search pages. Company job boards (Sources) are the safer option.
        </Alert>
        <Checkbox
          label="I understand the risk. Read my LinkedIn job searches."
          checked={settings.linkedinScanning}
          onChange={(e) => update.mutate({ linkedinScanning: e.target.checked })}
        />
        {settings.linkedinScanning && (
          <Field label="Result pages per search per scan (25 jobs each)">
            <Select
              value={settings.linkedinMaxPages}
              onChange={(e) => update.mutate({ linkedinMaxPages: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {update.error && <Alert tone="danger">{errorMessage(update.error)}</Alert>}
      </div>
    </Card>
  );
}

export function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />
      <Card title="Browser extension">
        <p className="mb-3 text-sm text-muted">
          The Chrome extension reads and fills application forms for your AI client.
        </p>
        <ExtensionPairing />
      </Card>
      <Card title="Connect your AI client">
        <p className="mb-3 text-sm text-muted">
          Any MCP-capable client can read your profile and answers and fill applications.
        </p>
        <McpSetupPanel />
      </Card>
      <Card title="LLM connections">
        <p className="mb-3 text-sm text-muted">
          Used inside the app for resume parsing. Any provider works, including local models. Your chat client (Claude
          Code, Codex, Cursor, …) connects separately over MCP.
        </p>
        <LlmConnectionsList />
      </Card>
      <PreferencesCard />
      <EeoCard />
      <AppSettingsCard />
      <LinkedInCard />
    </div>
  );
}
