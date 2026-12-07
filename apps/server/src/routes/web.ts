import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { TOKEN_COOKIE } from "../plugins/auth.ts";

/**
 * Serves the built web UI. The HTML response carries the Hub token as an HttpOnly, SameSite=Strict cookie, so the
 * UI is authenticated without ever exposing the token to scripts. Unknown non-API paths fall back to the SPA.
 */
export async function registerWebRoutes(app: FastifyInstance, webDir: string, token: string): Promise<void> {
  const indexPath = join(webDir, "index.html");
  if (!existsSync(indexPath)) {
    app.log.warn(`Web UI not built (${indexPath} missing); run \`pnpm --filter @aja/web build\``);
    return;
  }
  const html = readFileSync(indexPath, "utf8");
  const cookie = `${TOKEN_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/`;

  await app.register(fastifyStatic, { root: webDir, index: false, wildcard: false, prefix: "/" });
  await app.register(fastifyStatic, { root: join(webDir, "assets"), prefix: "/assets/", decorateReply: false });

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    if (request.method !== "GET" || path.startsWith("/api") || path.startsWith("/mcp")) {
      return reply.code(404).send({ error: "not_found", message: `Route ${request.method} ${path} not found` });
    }
    return reply.header("set-cookie", cookie).header("cache-control", "no-store").type("text/html").send(html);
  });
}
