import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import { PROTOCOL_VERSION } from "@aja/protocol";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { buildApp } from "../app.ts";
import { ExtensionBridge, ExtensionUnavailableError } from "./bridge.ts";

const TOKEN = "hub";
const ORIGIN = "chrome-extension://abcdefghijklmnop";
let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;
let bridge: ExtensionBridge;
let port: number;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  core = createTestCore();
  bridge = new ExtensionBridge();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore(), bridge });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("not listening");
  port = address.port;
});

afterEach(async () => {
  for (const s of sockets) s.terminate();
  sockets.length = 0;
  await app.close();
  core.cleanup();
});

function open(query: string, origin = ORIGIN): WebSocket {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/ext?${query}`, { origin });
  sockets.push(socket);
  return socket;
}

const closed = (socket: WebSocket) =>
  new Promise<{ code: number; reason: string }>((resolve) =>
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString() })),
  );
const nextMessage = (socket: WebSocket) =>
  new Promise<Record<string, unknown>>((resolve) =>
    socket.once("message", (data) => resolve(JSON.parse(data.toString()))),
  );

async function pair(): Promise<string> {
  const { code } = (
    await app.inject({
      method: "POST",
      url: "/api/extension/pairing-code",
      headers: { authorization: `Bearer ${TOKEN}` },
    })
  ).json();
  const socket = open(`pair=${code}`);
  const message = await nextMessage(socket);
  expect(message.type).toBe("paired");
  return message.token as string;
}

/** Connects as a paired extension that answers requests with `handler`. */
async function connectExtension(handler: (method: string, params: unknown) => unknown): Promise<WebSocket> {
  const token = await pair();
  const socket = open(`token=${token}`);
  await new Promise((resolve) => socket.on("open", resolve));
  socket.on("message", (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.type !== "request") return;
    try {
      socket.send(JSON.stringify({ type: "response", id: msg.id, ok: true, result: handler(msg.method, msg.params) }));
    } catch (error) {
      socket.send(JSON.stringify({ type: "response", id: msg.id, ok: false, error: (error as Error).message }));
    }
  });
  const ready = new Promise((resolve) => bridge.once("status", resolve));
  socket.send(
    JSON.stringify({ type: "hello", protocolVersion: PROTOCOL_VERSION, extensionVersion: "0.1.0", browser: "chrome" }),
  );
  await ready;
  return socket;
}

describe("extension pairing", () => {
  it("rejects web page origins", async () => {
    expect((await closed(open("token=x", "https://evil.example"))).code).toBe(4003);
  });

  it("rejects wrong codes and unknown tokens", async () => {
    await app.inject({
      method: "POST",
      url: "/api/extension/pairing-code",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect((await closed(open("pair=000000x"))).code).toBe(4001);
    expect((await closed(open("token=nope"))).code).toBe(4001);
  });

  it("issues a token for a valid code, once", async () => {
    const { code } = (
      await app.inject({
        method: "POST",
        url: "/api/extension/pairing-code",
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    ).json();
    const first = open(`pair=${code}`);
    expect((await nextMessage(first)).type).toBe("paired");
    expect((await closed(open(`pair=${code}`))).code).toBe(4001);
  });

  it("requires the Hub token to create a pairing code", async () => {
    expect((await app.inject({ method: "POST", url: "/api/extension/pairing-code" })).statusCode).toBe(401);
  });
});

describe("extension bridge", () => {
  it("fails fast when no extension is connected", async () => {
    await expect(bridge.request("list_tabs", {})).rejects.toBeInstanceOf(ExtensionUnavailableError);
  });

  it("round-trips validated requests and reports status", async () => {
    await connectExtension((method) =>
      method === "list_tabs" ? [{ tabId: 7, url: "https://x.test", title: "X", controlled: true }] : null,
    );
    expect(bridge.status()).toMatchObject({ connected: true, extensionVersion: "0.1.0" });
    expect(await bridge.request("list_tabs", {})).toEqual([
      { tabId: 7, url: "https://x.test", title: "X", controlled: true },
    ]);
    const status = await app.inject({ url: "/api/extension/status", headers: { authorization: `Bearer ${TOKEN}` } });
    expect(status.json()).toMatchObject({ connected: true, paired: true });
  });

  it("surfaces extension errors and invalid results", async () => {
    await connectExtension((method) => {
      if (method === "close_tab") throw new Error("No such tab");
      return { nonsense: true };
    });
    await expect(bridge.request("close_tab", { tabId: 1 })).rejects.toThrow("No such tab");
    await expect(bridge.request("open_tab", { url: "https://x.test" })).rejects.toThrow("invalid open_tab result");
  });

  it("rejects pending requests when the extension disconnects, and unpair closes it", async () => {
    const socket = await connectExtension(() => new Promise(() => {}));
    socket.removeAllListeners("message");
    const pending = bridge.request("page_text", { tabId: 1 });
    socket.close();
    await expect(pending).rejects.toThrow("disconnected");

    const again = await connectExtension(() => []);
    const gone = closed(again);
    await app.inject({ method: "POST", url: "/api/extension/unpair", headers: { authorization: `Bearer ${TOKEN}` } });
    expect((await gone).code).toBe(4003);
  });
});
