import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { runCommand } from "../src/commands.ts";
import { type ConnectionState, DEFAULT_HUB, HubConnection, redeemPairingCode } from "../src/hub-connection.ts";

export type PopupMessage =
  | { type: "get_state" }
  | { type: "pair"; code: string; hubUrl?: string }
  | { type: "unpair" }
  | { type: "reconnect" };

export default defineBackground(() => {
  const store = browser.storage.local;
  const hubUrl = async () => ((await store.get("hubUrl")).hubUrl as string | undefined) ?? DEFAULT_HUB;

  const connection = new HubConnection({
    hubUrl,
    token: async () => ((await store.get("token")).token as string | undefined) ?? null,
    onRequest: runCommand,
    onState: (state: ConnectionState) => {
      void browser.action.setBadgeText({ text: state.status === "connected" ? "" : "!" });
      void browser.action.setBadgeBackgroundColor({ color: state.status === "unpaired" ? "#d97706" : "#dc2626" });
    },
    version: browser.runtime.getManifest().version,
  });

  void connection.connect();
  // If Chrome suspended the worker, the alarm wakes it and reconnects.
  void browser.alarms.create("aja-keepalive", { periodInMinutes: 1 });
  browser.alarms.onAlarm.addListener(() => void connection.connect());
  // Pairing, unpairing or a new Hub address: reconnect with the new settings.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && ("token" in changes || "hubUrl" in changes)) connection.reconnectNow();
  });

  browser.runtime.onMessage.addListener((message: PopupMessage, _sender, sendResponse) => {
    (async () => {
      switch (message.type) {
        case "get_state":
          return { state: connection.state, hubUrl: await hubUrl() };
        case "pair": {
          const url = message.hubUrl?.trim() || (await hubUrl());
          const token = await redeemPairingCode(url, message.code.trim());
          await store.set({ token, hubUrl: url });
          return { ok: true };
        }
        case "unpair":
          await store.remove("token");
          return { ok: true };
        case "reconnect":
          connection.reconnectNow();
          return { ok: true };
      }
    })()
      .then(sendResponse)
      .catch((error: Error) => sendResponse({ ok: false, error: error.message }));
    return true;
  });
});
