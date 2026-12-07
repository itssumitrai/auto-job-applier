import { hubMessageSchema, PROTOCOL_VERSION, type RequestMessage } from "@aja/protocol";

export const DEFAULT_HUB = "ws://127.0.0.1:4319";

export interface ConnectionState {
  status: "unpaired" | "connecting" | "connected" | "disconnected";
  error: string | null;
}

/**
 * WebSocket client to the Hub with exponential backoff. Sends a ping every 20 s, which also keeps the MV3 service
 * worker alive while connected.
 */
export class HubConnection {
  private socket: WebSocket | null = null;
  private retryMs = 1000;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  state: ConnectionState = { status: "unpaired", error: null };

  constructor(
    private readonly options: {
      hubUrl: () => Promise<string>;
      token: () => Promise<string | null>;
      onRequest: (request: RequestMessage) => Promise<unknown>;
      onState: (state: ConnectionState) => void;
      version: string;
    },
  ) {}

  private setState(state: ConnectionState): void {
    this.state = state;
    this.options.onState(state);
  }

  async connect(): Promise<void> {
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return;
    const token = await this.options.token();
    if (!token) {
      this.setState({ status: "unpaired", error: null });
      return;
    }
    this.setState({ status: "connecting", error: null });
    const socket = new WebSocket(`${await this.options.hubUrl()}/ws/ext?token=${encodeURIComponent(token)}`);
    this.socket = socket;

    socket.addEventListener("open", () => {
      this.retryMs = 1000;
      socket.send(
        JSON.stringify({
          type: "hello",
          protocolVersion: PROTOCOL_VERSION,
          extensionVersion: this.options.version,
          browser: "chrome",
        }),
      );
      this.pingTimer = setInterval(
        () => socket.send(JSON.stringify({ type: "event", event: "log", data: { ping: true } })),
        20_000,
      );
      this.setState({ status: "connected", error: null });
    });

    socket.addEventListener("message", (event) => {
      const parsed = hubMessageSchema.safeParse(JSON.parse(String(event.data)));
      if (!parsed.success || parsed.data.type !== "request") return;
      const request = parsed.data;
      this.options
        .onRequest(request)
        .then((result) => socket.send(JSON.stringify({ type: "response", id: request.id, ok: true, result })))
        .catch((error: Error) =>
          socket.send(JSON.stringify({ type: "response", id: request.id, ok: false, error: error.message })),
        );
    });

    socket.addEventListener("close", (event) => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.socket = null;
      if (event.code === 4001 || event.code === 4003) {
        // Token rejected or unpaired from the web app: stop retrying until the user pairs again.
        this.setState({ status: "unpaired", error: event.reason || "Pairing was revoked" });
        return;
      }
      this.setState({ status: "disconnected", error: "Hub not reachable; is the app running?" });
      this.retryTimer = setTimeout(() => void this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 30_000);
    });
  }

  reconnectNow(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryMs = 1000;
    this.socket?.close();
    void this.connect();
  }
}

/** Exchanges a pairing code for a token over a one-off socket. */
export function redeemPairingCode(hubUrl: string, code: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${hubUrl}/ws/ext?pair=${encodeURIComponent(code)}`);
    socket.addEventListener("message", (event) => {
      const parsed = hubMessageSchema.safeParse(JSON.parse(String(event.data)));
      if (parsed.success && parsed.data.type === "paired") resolve(parsed.data.token);
    });
    socket.addEventListener("close", (event) => {
      if (event.code !== 1000) reject(new Error(event.reason || "Pairing failed; is the app running?"));
    });
    socket.addEventListener("error", () => reject(new Error("Could not reach the app. Is it running?")));
  });
}
