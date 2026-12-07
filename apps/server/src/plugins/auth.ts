import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";

export const TOKEN_COOKIE = "aja_token";
/** Cookie-authenticated writes must carry this header; browsers can't add it cross-origin without a CORS preflight. */
export const CSRF_HEADER = "x-aja-request";

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const PUBLIC_ROUTES = new Set(["/api/health"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function readCookie(request: FastifyRequest, name: string): string | undefined {
  for (const part of request.headers.cookie?.split(";") ?? []) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

/**
 * Every request must target a loopback Host (blocks DNS rebinding) and, outside public routes, carry the Hub token
 * as a Bearer header (MCP clients, extension) or the `aja_token` cookie (web UI).
 */
export function registerAuth(app: FastifyInstance, token: string): void {
  app.addHook("onRequest", async (request, reply) => {
    const host = request.hostname.replace(/:\d+$/, "");
    if (!ALLOWED_HOSTS.has(host)) return reply.code(403).send({ error: "forbidden_host" });

    const path = request.url.split("?")[0] ?? "";
    if (PUBLIC_ROUTES.has(path) || (!path.startsWith("/api") && !path.startsWith("/mcp"))) return;

    const bearer = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (bearer !== undefined) {
      if (safeEqual(bearer, token)) return;
      return reply.code(401).send({ error: "unauthorized" });
    }

    const cookie = readCookie(request, TOKEN_COOKIE);
    if (cookie !== undefined && safeEqual(cookie, token)) {
      if (SAFE_METHODS.has(request.method) || request.headers[CSRF_HEADER] === "1") return;
      return reply.code(403).send({ error: "csrf_header_required" });
    }

    return reply.code(401).send({ error: "unauthorized" });
  });
}
