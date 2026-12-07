import { browser } from "wxt/browser";
import type { ConnectionState } from "../../src/hub-connection.ts";
import type { PopupMessage } from "../background.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const send = <T>(message: PopupMessage) => browser.runtime.sendMessage(message) as Promise<T>;

const LABELS: Record<ConnectionState["status"], string> = {
  connected: "Connected to the app.",
  connecting: "Connecting…",
  disconnected: "The app isn't reachable. Is it running?",
  unpaired: "Not paired yet.",
};

async function refresh(): Promise<void> {
  const { state, hubUrl } = await send<{ state: ConnectionState; hubUrl: string }>({ type: "get_state" });
  $("status").textContent = LABELS[state.status];
  $("error").textContent = state.error ?? "";
  $("pair").hidden = state.status !== "unpaired";
  $("paired").hidden = state.status === "unpaired";
  $<HTMLInputElement>("hub").value = hubUrl;
}

$("pair").addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = $<HTMLInputElement>("code").value;
  const hubUrl = $<HTMLInputElement>("hub").value;
  const result = await send<{ ok: boolean; error?: string }>({ type: "pair", code, hubUrl });
  if (!result.ok) $("error").textContent = result.error ?? "Pairing failed";
  setTimeout(refresh, 500);
});
$("reconnect").addEventListener("click", () => send({ type: "reconnect" }).then(() => setTimeout(refresh, 500)));
$("unpair").addEventListener("click", () => send({ type: "unpair" }).then(refresh));

void refresh();
setInterval(refresh, 2000);
