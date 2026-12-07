import { useQuery } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api.ts";
import { Button, Spinner } from "./ui.tsx";

interface McpSetup {
  mcpUrl: string;
  clients: { id: string; name: string; instructions: string; snippet: string }[];
  skill: { pluginDir: string | null; claudeCodeInstall: string | null; markdown: string | null };
}

function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-md border border-border bg-bg p-3 pr-12 text-xs">{text}</pre>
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

/** Copy-paste instructions for connecting LLM clients (Claude Code, Codex, Cursor, …) to the MCP server. */
export function McpSetupPanel() {
  const { data } = useQuery({ queryKey: ["mcp-setup"], queryFn: () => api<McpSetup>("/api/mcp/setup") });
  const [selected, setSelected] = useState("claude-code");
  if (!data) return <Spinner />;
  const client = data.clients.find((c) => c.id === selected) ?? data.clients[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1" role="tablist">
        {data.clients.map((c) => (
          <Button
            key={c.id}
            role="tab"
            aria-selected={c.id === client?.id}
            variant={c.id === client?.id ? "primary" : "secondary"}
            onClick={() => setSelected(c.id)}
          >
            {c.name}
          </Button>
        ))}
      </div>
      {client && (
        <div className="space-y-2">
          <p className="text-sm">{client.instructions}</p>
          <CopyBlock text={client.snippet} />
          <p className="text-xs text-muted">Contains your private access token — don't share it.</p>
        </div>
      )}
      <div className="space-y-2 border-t border-border pt-4">
        <h3 className="font-medium">Teach your LLM how to apply</h3>
        <p className="text-sm text-muted">
          The job-apply skill explains the workflow and rules (never invent answers, ask then save, confirm every
          submission). MCP clients also receive it automatically as server instructions and the "job-apply-guide"
          prompt.
        </p>
        {data.skill.claudeCodeInstall && (
          <>
            <p className="text-sm">Claude Code — install the plugin (skill + MCP config):</p>
            <CopyBlock text={data.skill.claudeCodeInstall} />
          </>
        )}
        {data.skill.markdown && (
          <details>
            <summary className="cursor-pointer text-sm">
              Other clients — paste this into the system prompt or AGENTS.md
            </summary>
            <div className="mt-2">
              <CopyBlock text={data.skill.markdown} />
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
