import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { api } from "../lib/api.ts";
import { Alert, Button, Spinner } from "./ui.tsx";

interface ExtensionStatus {
  connected: boolean;
  paired: boolean;
  extensionVersion: string | null;
  connectedAt: string | null;
}

export const extensionStatusKey = ["extension-status"] as const;

/** Connection status of the Chrome extension, plus pairing with a short-lived code. */
export function ExtensionPairing() {
  const client = useQueryClient();
  const status = useQuery({
    queryKey: extensionStatusKey,
    queryFn: () => api<ExtensionStatus>("/api/extension/status"),
  });
  const code = useMutation({
    mutationFn: () => api<{ code: string; expiresAt: string }>("/api/extension/pairing-code", { method: "POST" }),
  });
  const unpair = useMutation({
    mutationFn: () => api<ExtensionStatus>("/api/extension/unpair", { method: "POST" }),
    onSuccess: (data) => client.setQueryData(extensionStatusKey, data),
  });

  if (!status.data) return <Spinner />;
  const { connected, paired, extensionVersion } = status.data;

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm">
        {connected ? (
          <>
            <CheckCircle2 className="size-4 text-success" /> Connected (extension {extensionVersion})
          </>
        ) : (
          <>
            <CircleAlert className="size-4 text-warning" />{" "}
            {paired ? "Paired, but Chrome isn't connected right now" : "Not paired"}
          </>
        )}
      </p>
      {code.data && !connected && (
        <Alert tone="accent">
          Enter <span className="font-mono text-lg font-semibold tracking-widest">{code.data.code}</span> in the
          extension popup. The code expires at {new Date(code.data.expiresAt).toLocaleTimeString()}.
        </Alert>
      )}
      <div className="flex gap-2">
        <Button variant={paired ? "secondary" : "primary"} busy={code.isPending} onClick={() => code.mutate()}>
          {paired ? "Pair again" : "Get pairing code"}
        </Button>
        {paired && (
          <Button variant="danger" busy={unpair.isPending} onClick={() => unpair.mutate()}>
            Unpair
          </Button>
        )}
      </div>
    </div>
  );
}
