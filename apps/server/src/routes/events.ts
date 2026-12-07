import type { ChangeEvent, Core } from "@aja/core";
import type { FastifyInstance } from "fastify";

const KEEPALIVE_MS = 25_000;

/** Server-sent events: pushes every data change so open UIs refresh immediately, whoever made the change. */
export function registerEventRoutes(app: FastifyInstance, core: Core): void {
  app.get("/api/events", (request, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write("retry: 2000\n\n");

    const onChange = (event: ChangeEvent) => res.write(`event: change\ndata: ${JSON.stringify(event)}\n\n`);
    const keepalive = setInterval(() => res.write(": keepalive\n\n"), KEEPALIVE_MS);
    core.bus.on("change", onChange);

    request.raw.on("close", () => {
      clearInterval(keepalive);
      core.bus.off("change", onChange);
    });
  });
}
