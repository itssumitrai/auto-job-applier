import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { invalidateForEntity } from "./queries.ts";
import type { ChangeEvent } from "./types.ts";

/**
 * Subscribes to the Hub's change stream so edits made elsewhere (the LLM via MCP, another tab) appear immediately.
 * EventSource reconnects on its own after the Hub restarts.
 */
export function useLiveUpdates(): void {
  const client = useQueryClient();
  useEffect(() => {
    const source = new EventSource("/api/events", { withCredentials: true });
    source.addEventListener("change", (message) => {
      const event = JSON.parse((message as MessageEvent<string>).data) as ChangeEvent;
      invalidateForEntity(client, event.entity);
    });
    return () => source.close();
  }, [client]);
}
