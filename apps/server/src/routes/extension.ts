import type { Core } from "@aja/core";
import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ExtensionBridge } from "../bridge/bridge.ts";
import type { Pairing } from "../bridge/pairing.ts";

const wsQuery = z.object({ token: z.string().optional(), pair: z.string().optional() });

/**
 * The extension's WebSocket (/ws/ext) plus pairing and status endpoints for the web UI. Only chrome-extension://
 * origins may open the socket, so web pages can't connect or brute-force pairing codes.
 */
export async function registerExtensionRoutes(
  app: FastifyInstance,
  core: Core,
  bridge: ExtensionBridge,
  pairing: Pairing,
): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 32 * 1024 * 1024 } });

  bridge.on("status", () =>
    core.bus.emit("change", { entity: "extension", entityId: "bridge", action: "update", source: "system" }),
  );

  app.get("/ws/ext", { websocket: true }, (socket, request) => {
    const origin = request.headers.origin ?? "";
    if (!origin.startsWith("chrome-extension://")) {
      socket.close(4003, "forbidden origin");
      return;
    }
    const query = wsQuery.safeParse(request.query);
    if (!query.success) {
      socket.close(4001, "bad request");
      return;
    }
    const { token, pair } = query.data;
    if (pair !== undefined) {
      const issued = pairing.redeem(pair);
      if (!issued) {
        socket.close(4001, "invalid or expired pairing code");
        return;
      }
      socket.send(JSON.stringify({ type: "paired", token: issued }));
      socket.close(1000, "paired");
      return;
    }
    if (!token || !pairing.isValidToken(token)) {
      socket.close(4001, "unauthorized");
      return;
    }
    bridge.attach(socket);
  });

  app.post("/api/extension/pairing-code", async () => pairing.createCode());

  app.get("/api/extension/status", async () => ({ ...bridge.status(), paired: pairing.isPaired() }));

  app.post("/api/extension/unpair", async () => {
    pairing.unpair();
    bridge.disconnect();
    return { ...bridge.status(), paired: false };
  });
}
