import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  type EventMessage,
  extensionMessageSchema,
  type Method,
  type MethodParams,
  type MethodResult,
  methods,
  PROTOCOL_VERSION,
} from "@aja/protocol";

/** The subset of a WebSocket the bridge needs; keeps it testable without a real socket. */
export interface BridgeSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: "message", listener: (data: Buffer | string) => void): void;
  on(event: "close", listener: () => void): void;
}

export class ExtensionUnavailableError extends Error {
  constructor(message = "The browser extension is not connected. Open Chrome and check the extension is paired.") {
    super(message);
    this.name = "ExtensionUnavailableError";
  }
}

export interface BridgeStatus {
  connected: boolean;
  extensionVersion: string | null;
  connectedAt: string | null;
}

interface Pending {
  method: Method;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Request/response over the extension's WebSocket. One extension connection at a time: a new one replaces the old
 * (e.g. after the service worker restarts). Emits `status` on connect/disconnect and `event` for extension events.
 */
export class ExtensionBridge extends EventEmitter<{ status: [BridgeStatus]; event: [EventMessage] }> {
  private socket: BridgeSocket | null = null;
  private info: { version: string; connectedAt: Date } | null = null;
  private readonly pending = new Map<string, Pending>();

  status(): BridgeStatus {
    return {
      connected: this.socket !== null && this.info !== null,
      extensionVersion: this.info?.version ?? null,
      connectedAt: this.info?.connectedAt.toISOString() ?? null,
    };
  }

  attach(socket: BridgeSocket): void {
    this.socket?.close(4000, "replaced by a newer connection");
    this.socket = socket;
    this.info = null;

    socket.on("message", (data) => this.onMessage(socket, data));
    socket.on("close", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.info = null;
      this.failAll(new ExtensionUnavailableError("The browser extension disconnected"));
      this.emit("status", this.status());
    });
  }

  disconnect(): void {
    this.socket?.close(4003, "unpaired");
  }

  private onMessage(socket: BridgeSocket, data: Buffer | string): void {
    let parsed: ReturnType<typeof extensionMessageSchema.safeParse>;
    try {
      parsed = extensionMessageSchema.safeParse(JSON.parse(data.toString()));
    } catch {
      return;
    }
    if (!parsed.success) return;
    const message = parsed.data;

    if (message.type === "hello") {
      if (message.protocolVersion !== PROTOCOL_VERSION) {
        socket.close(4002, `protocol ${PROTOCOL_VERSION} required`);
        return;
      }
      this.info = { version: message.extensionVersion, connectedAt: new Date() };
      this.emit("status", this.status());
    } else if (message.type === "event") {
      this.emit("event", message);
    } else {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (!message.ok) {
        pending.reject(new Error(message.error ?? `${pending.method} failed`));
        return;
      }
      const result = methods[pending.method].result.safeParse(message.result);
      if (result.success) pending.resolve(result.data);
      else pending.reject(new Error(`Extension returned an invalid ${pending.method} result`));
    }
  }

  /** Sends a command to the extension and resolves with its validated result. */
  request<M extends Method>(
    method: M,
    params: MethodParams<M>,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  ): Promise<MethodResult<M>> {
    const socket = this.socket;
    if (!socket || !this.info) return Promise.reject(new ExtensionUnavailableError());
    const validated = methods[method].params.parse(params);
    const id = randomUUID();

    return new Promise<MethodResult<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Extension did not answer ${method} within ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);
      this.pending.set(id, { method, resolve: resolve as (v: unknown) => void, reject, timer });
      socket.send(JSON.stringify({ type: "request", id, method, params: validated }));
    });
  }

  private failAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }
}
