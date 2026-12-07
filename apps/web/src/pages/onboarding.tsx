import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useState } from "react";
import { type FieldDef, FieldForm } from "../components/field-form.tsx";
import { LlmConnectionForm } from "../components/llm-connections.tsx";
import { ResumeUpload } from "../components/resume-upload.tsx";
import { Alert, Button, Card, Spinner } from "../components/ui.tsx";
import { errorMessage } from "../lib/api.ts";
import { useAppSettings, useLlmConnections, usePreferences, useProfile, useUpdateProfile } from "../lib/queries.ts";
import { WorkAuthorization } from "./profile.tsx";
import { EeoCard } from "./settings.tsx";

const STEPS = ["Connect an LLM", "Upload your resume", "Common questions"] as const;

const commonFields: FieldDef[] = [
  { name: "noticePeriod", label: "Notice period", type: "text", hint: "e.g. 2 weeks, immediately" },
  { name: "earliestStartDate", label: "Earliest start date", type: "date" },
  {
    name: "willingToRelocate",
    label: "Willing to relocate?",
    type: "select",
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ],
  },
  { name: "salaryMin", label: "Minimum expected salary", type: "number" },
  { name: "salaryCurrency", label: "Currency", type: "text" },
];

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex flex-wrap gap-4 text-sm">
      {STEPS.map((label, i) => (
        <li key={label} className={`flex items-center gap-2 ${i === step ? "font-semibold" : "text-muted"}`}>
          <span
            className={`flex size-6 items-center justify-center rounded-full border ${i < step ? "border-success bg-success text-white" : i === step ? "border-accent text-accent" : "border-border"}`}
          >
            {i < step ? <Check className="size-3.5" /> : i + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

function ConnectStep({ onNext }: { onNext: () => void }) {
  const { data: connections } = useLlmConnections();
  const existing = connections?.find((c) => c.isDefault);
  return (
    <Card title="Connect an LLM">
      <p className="mb-4 text-sm text-muted">
        The app uses an LLM to read your resume. Use any provider, or a local model through Ollama or LM Studio so
        nothing leaves your machine. You can skip this and let your MCP client (Claude Code, Codex, Cursor, …) do it.
      </p>
      {existing ? (
        <div className="space-y-3">
          <Alert tone="success">Connected: {existing.name}</Alert>
          <Button variant="primary" onClick={onNext}>
            Continue
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <LlmConnectionForm onCreated={onNext} />
          <Button variant="ghost" onClick={onNext}>
            Skip — I'll use my MCP client
          </Button>
        </div>
      )}
    </Card>
  );
}

function CommonQuestionsStep({ onFinish, finishing }: { onFinish: () => void; finishing: boolean }) {
  const { data } = useProfile();
  const update = useUpdateProfile();
  const { query: prefs, update: updatePrefs } = usePreferences();
  if (!data || !prefs.data) return <Spinner />;
  const { profile } = data;
  return (
    <div className="space-y-6">
      <WorkAuthorization
        key={data.updatedAt}
        value={profile.workAuthorization}
        busy={update.isPending}
        onSave={(workAuthorization) => update.mutate({ workAuthorization })}
      />
      <Card title="Availability & salary">
        {update.error && <Alert tone="danger">{errorMessage(update.error)}</Alert>}
        <FieldForm
          key={`common-${data.updatedAt}`}
          fields={commonFields}
          initial={{
            noticePeriod: profile.noticePeriod,
            earliestStartDate: profile.earliestStartDate,
            willingToRelocate: profile.willingToRelocate === null ? null : profile.willingToRelocate ? "yes" : "no",
            salaryMin: profile.salaryExpectation?.min,
            salaryCurrency: profile.salaryExpectation?.currency ?? "USD",
          }}
          busy={update.isPending}
          onSubmit={(v) =>
            update.mutate({
              noticePeriod: v.noticePeriod as string | null,
              earliestStartDate: v.earliestStartDate as string | null,
              willingToRelocate: v.willingToRelocate === null ? null : v.willingToRelocate === "yes",
              salaryExpectation:
                v.salaryMin === null
                  ? null
                  : {
                      min: v.salaryMin as number,
                      max: profile.salaryExpectation?.max ?? null,
                      currency: ((v.salaryCurrency as string | null) ?? "USD").toUpperCase(),
                      period: profile.salaryExpectation?.period ?? "year",
                    },
            })
          }
        />
      </Card>
      <Card title="Where do you want to work?">
        <div className="flex flex-wrap gap-4 text-sm">
          {(["remote", "hybrid", "onsite"] as const).map((w) => (
            <label key={w} className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.data.workplaceTypes.includes(w)}
                onChange={(e) =>
                  updatePrefs.mutate({
                    workplaceTypes: e.target.checked
                      ? [...prefs.data.workplaceTypes, w]
                      : prefs.data.workplaceTypes.filter((x) => x !== w),
                  })
                }
              />
              {w}
            </label>
          ))}
        </div>
      </Card>
      <EeoCard />
      <Button variant="primary" busy={finishing} onClick={onFinish}>
        Finish
      </Button>
    </div>
  );
}

export function OnboardingPage() {
  const [step, setStep] = useState(0);
  const navigate = useNavigate();
  const { update: updateSettings } = useAppSettings();
  const finish = () =>
    updateSettings.mutate({ onboardingCompleted: true }, { onSuccess: () => navigate({ to: "/profile" }) });

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-2 text-2xl font-semibold">Welcome</h1>
      <p className="mb-6 text-sm text-muted">
        A few minutes of setup so applications can be filled from your data. Everything stays on this computer.
      </p>
      <Stepper step={step} />
      {step === 0 && <ConnectStep onNext={() => setStep(1)} />}
      {step === 1 && (
        <Card title="Upload your resume">
          <ResumeUpload onApplied={() => setStep(2)} />
          <Button className="mt-4" variant="ghost" onClick={() => setStep(2)}>
            Skip for now
          </Button>
        </Card>
      )}
      {step === 2 && <CommonQuestionsStep onFinish={finish} finishing={updateSettings.isPending} />}
      <button type="button" className="mt-6 text-sm text-muted underline" onClick={finish}>
        Skip setup
      </button>
    </div>
  );
}
