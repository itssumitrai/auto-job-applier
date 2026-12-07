import { useQuery } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { type ReactNode, useState } from "react";
import { api } from "../lib/api.ts";
import { Alert, Badge, Button, Spinner } from "./ui.tsx";

interface ClientSetup {
  id: string;
  name: string;
  kind: "terminal" | "editor" | "desktop" | "other";
  localModels: boolean;
  connect: string;
  snippet: string;
  skill: string;
  skillCommand?: string;
  prompts: string | null;
}

interface McpSetup {
  mcpUrl: string;
  clients: ClientSetup[];
  testPrompt: string;
  startPrompt: string;
  unattendedPrompt: string;
  skill: { pluginDir: string | null; claudeCodeInstall: string | null; markdown: string | null };
}

const KINDS: { kind: ClientSetup["kind"]; label: string }[] = [
  { kind: "terminal", label: "Terminal" },
  { kind: "editor", label: "Editors" },
  { kind: "desktop", label: "Desktop apps" },
  { kind: "other", label: "Other" },
];

function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-md border border-border bg-bg p-3 pr-12 text-xs whitespace-pre-wrap">
        {text}
      </pre>
      <Button
        variant="ghost"
        className="absolute top-1.5 right-1.5"
        aria-label="Copy"
        onClick={() => {
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
      </Button>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs text-accent-fg">
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <h4 className="font-medium">{title}</h4>
        {children}
      </div>
    </li>
  );
}

/**
 * Step-by-step setup for any MCP client (Claude Code, Codex, Gemini CLI, Cursor, VS Code, LM Studio, …): connect,
 * give it the job-apply instructions, check the connection, start applying.
 */
export function McpSetupPanel() {
  const { data } = useQuery({ queryKey: ["mcp-setup"], queryFn: () => api<McpSetup>("/api/mcp/setup") });
  const [selected, setSelected] = useState("claude-code");
  if (!data) return <Spinner />;
  const client = data.clients.find((c) => c.id === selected) ?? data.clients[0];
  if (!client) return null;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        {KINDS.map(({ kind, label }) => {
          const group = data.clients.filter((c) => c.kind === kind);
          if (group.length === 0) return null;
          return (
            <div key={kind} className="flex flex-wrap items-center gap-1" role="tablist" aria-label={label}>
              <span className="w-24 shrink-0 text-xs text-muted">{label}</span>
              {group.map((c) => (
                <Button
                  key={c.id}
                  role="tab"
                  aria-selected={c.id === client.id}
                  variant={c.id === client.id ? "primary" : "secondary"}
                  onClick={() => setSelected(c.id)}
                >
                  {c.name}
                </Button>
              ))}
            </div>
          );
        })}
      </div>

      <ol className="space-y-5">
        <Step n={1} title={`Connect ${client.name}`}>
          {client.localModels && (
            <div>
              <Badge tone="accent">works with local models</Badge>
            </div>
          )}
          <p className="text-sm">{client.connect}</p>
          <CopyBlock text={client.snippet} />
          <p className="text-xs text-muted">
            Contains your private access token or the path to this app — don't share it. Keep this app running while you
            apply.
          </p>
        </Step>

        <Step n={2} title="Teach it how to apply">
          <p className="text-sm text-muted">
            Every client gets the core rules automatically (never invent answers, ask then save, every submission needs
            your click). The full job-apply instructions make it work much better.
          </p>
          <p className="text-sm">{client.skill}</p>
          {client.skillCommand && <CopyBlock text={client.skillCommand} />}
          {!client.skillCommand && data.skill.markdown && (
            <details>
              <summary className="cursor-pointer text-sm">Show the job-apply instructions</summary>
              <div className="mt-2">
                <CopyBlock text={data.skill.markdown} />
              </div>
            </details>
          )}
        </Step>

        <Step n={3} title="Check the connection">
          <p className="text-sm">Ask it:</p>
          <CopyBlock text={data.testPrompt} />
          <p className="text-xs text-muted">
            It should show your name and details. If it can't find the tools, restart the client.
          </p>
        </Step>

        <Step n={4} title="Start applying">
          <p className="text-sm">
            Queue jobs on the Jobs page and keep Chrome open with the extension paired; it opens each job for you. Ask:
          </p>
          <CopyBlock text={data.startPrompt} />
          <p className="text-sm">Not watching? Questions go to your Inbox instead:</p>
          <CopyBlock text={data.unattendedPrompt} />
          {client.prompts && <p className="text-sm text-muted">Shortcut: {client.prompts}</p>}
        </Step>
      </ol>

      {client.localModels && (
        <Alert>
          Local models: pick one that's good at tool calling (larger is better), and try Settings → Dry run first. Small
          models may skip steps; nothing is ever submitted without your click either way.
        </Alert>
      )}
    </div>
  );
}
