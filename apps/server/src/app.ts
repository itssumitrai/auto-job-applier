import type { Core } from "@aja/core";
import type { SecretStore } from "@aja/llm";
import type { Fetch } from "@aja/scanner";
import Fastify, { type FastifyInstance } from "fastify";
import { ExtensionBridge } from "./bridge/bridge.ts";
import { browserRequest } from "./bridge/browser-request.ts";
import { Pairing } from "./bridge/pairing.ts";
import { createLlmRuntime } from "./llm.ts";
import { createMcpContext } from "./mcp/context.ts";
import { registerAuth } from "./plugins/auth.ts";
import { registerAnswerRoutes } from "./routes/answers.ts";
import { registerDocumentRoutes } from "./routes/documents.ts";
import { registerErrorHandler } from "./routes/errors.ts";
import { registerEventRoutes } from "./routes/events.ts";
import { registerExtensionRoutes } from "./routes/extension.ts";
import { registerHealthRoutes } from "./routes/health.ts";
import { registerJobRoutes } from "./routes/jobs.ts";
import { registerLlmRoutes } from "./routes/llm.ts";
import { registerMcpRoutes } from "./routes/mcp.ts";
import { registerMcpSetupRoutes } from "./routes/mcp-setup.ts";
import { registerProfileRoutes } from "./routes/profile.ts";
import { registerQuestionRoutes } from "./routes/questions.ts";
import { registerResumeRoutes } from "./routes/resume.ts";
import { registerScanSourceRoutes } from "./routes/scan-sources.ts";
import { registerSettingsRoutes } from "./routes/settings.ts";
import { registerWebRoutes } from "./routes/web.ts";

export interface AppOptions {
  core: Core;
  token: string;
  secrets: SecretStore;
  /** job-apply SKILL.md, served as MCP prompts. */
  skillPath?: string;
  /** For the client setup page: where MCP is reachable and where the stdio proxy and plugin live. */
  mcpUrl?: string;
  stdioProxyPath?: string;
  pluginDir?: string;
  /** Browser extension connection; created when omitted (tests pass their own to drive it). */
  bridge?: ExtensionBridge;
  /** HTTP client for looking up job links; tests pass a fake so they never hit live sites. */
  fetch?: Fetch;
  /** Built web UI to serve (apps/web/dist); omitted in tests. */
  webDir?: string;
  logger?: boolean;
}

export async function buildApp({
  core,
  token,
  secrets,
  skillPath,
  mcpUrl = "http://127.0.0.1:4319/mcp",
  stdioProxyPath,
  pluginDir,
  bridge = new ExtensionBridge(),
  fetch = globalThis.fetch,
  webDir,
  logger = false,
}: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });
  registerErrorHandler(app);
  registerAuth(app, token);
  registerHealthRoutes(app);
  registerEventRoutes(app, core);
  registerProfileRoutes(app, core);
  registerAnswerRoutes(app, core);
  registerSettingsRoutes(app, core);
  registerJobRoutes(app, core, fetch);
  registerQuestionRoutes(app, core);
  registerScanSourceRoutes(app, core, { fetch, browser: browserRequest(bridge) });
  await registerDocumentRoutes(app, core);
  const llm = createLlmRuntime(core, secrets);
  registerLlmRoutes(app, core, secrets, llm);
  registerResumeRoutes(app, core, llm);
  await registerExtensionRoutes(app, core, bridge, new Pairing(secrets));
  registerMcpRoutes(app, createMcpContext(core, bridge, fetch, skillPath));
  registerMcpSetupRoutes(app, { mcpUrl, token, stdioProxyPath, pluginDir, skillPath });
  if (webDir) await registerWebRoutes(app, webDir, token);
  return app;
}
