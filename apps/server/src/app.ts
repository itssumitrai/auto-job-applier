import type { Core } from "@aja/core";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAuth } from "./plugins/auth.ts";
import { registerEventRoutes } from "./routes/events.ts";
import { registerHealthRoutes } from "./routes/health.ts";

export interface AppOptions {
  core: Core;
  token: string;
  logger?: boolean;
}

export function buildApp({ core, token, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger });
  registerAuth(app, token);
  registerHealthRoutes(app);
  registerEventRoutes(app, core);
  return app;
}
