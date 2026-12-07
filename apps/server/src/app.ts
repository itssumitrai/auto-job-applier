import type { Core } from "@aja/core";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAuth } from "./plugins/auth.ts";
import { registerAnswerRoutes } from "./routes/answers.ts";
import { registerDocumentRoutes } from "./routes/documents.ts";
import { registerErrorHandler } from "./routes/errors.ts";
import { registerEventRoutes } from "./routes/events.ts";
import { registerHealthRoutes } from "./routes/health.ts";
import { registerProfileRoutes } from "./routes/profile.ts";
import { registerSettingsRoutes } from "./routes/settings.ts";

export interface AppOptions {
  core: Core;
  token: string;
  logger?: boolean;
}

export async function buildApp({ core, token, logger = false }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });
  registerErrorHandler(app);
  registerAuth(app, token);
  registerHealthRoutes(app);
  registerEventRoutes(app, core);
  registerProfileRoutes(app, core);
  registerAnswerRoutes(app, core);
  registerSettingsRoutes(app, core);
  await registerDocumentRoutes(app, core);
  return app;
}
