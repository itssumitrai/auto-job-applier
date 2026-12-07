import type { Core } from "@aja/core";
import type { SecretStore } from "@aja/llm";
import Fastify, { type FastifyInstance } from "fastify";
import { createLlmRuntime } from "./llm.ts";
import { registerAuth } from "./plugins/auth.ts";
import { registerAnswerRoutes } from "./routes/answers.ts";
import { registerDocumentRoutes } from "./routes/documents.ts";
import { registerErrorHandler } from "./routes/errors.ts";
import { registerEventRoutes } from "./routes/events.ts";
import { registerHealthRoutes } from "./routes/health.ts";
import { registerLlmRoutes } from "./routes/llm.ts";
import { registerProfileRoutes } from "./routes/profile.ts";
import { registerResumeRoutes } from "./routes/resume.ts";
import { registerSettingsRoutes } from "./routes/settings.ts";
import { registerWebRoutes } from "./routes/web.ts";

export interface AppOptions {
  core: Core;
  token: string;
  secrets: SecretStore;
  /** Built web UI to serve (apps/web/dist); omitted in tests. */
  webDir?: string;
  logger?: boolean;
}

export async function buildApp({ core, token, secrets, webDir, logger = false }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });
  registerErrorHandler(app);
  registerAuth(app, token);
  registerHealthRoutes(app);
  registerEventRoutes(app, core);
  registerProfileRoutes(app, core);
  registerAnswerRoutes(app, core);
  registerSettingsRoutes(app, core);
  await registerDocumentRoutes(app, core);
  const llm = createLlmRuntime(core, secrets);
  registerLlmRoutes(app, core, secrets, llm);
  registerResumeRoutes(app, core, llm);
  if (webDir) await registerWebRoutes(app, webDir, token);
  return app;
}
