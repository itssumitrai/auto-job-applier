import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCore } from "@aja/core";
import { createSecretStore } from "@aja/llm";
import { createScanScheduler } from "@aja/scanner";
import { buildApp } from "./app.ts";
import { ExtensionBridge } from "./bridge/bridge.ts";
import { browserRequest } from "./bridge/browser-request.ts";
import { HOST, loadConfig } from "./config.ts";

const config = loadConfig();
const core = createCore({ dbPath: config.dbPath, filesDir: join(config.dataDir, "files") });
const secrets = createSecretStore(join(config.dataDir, "secrets.json"));
const webDir = process.env.AJA_WEB_DIR ?? fileURLToPath(new URL("../../web/dist", import.meta.url));
const skillPath = fileURLToPath(new URL("../../../plugin/skills/job-apply/SKILL.md", import.meta.url));
const bridge = new ExtensionBridge();
const app = await buildApp({
  core,
  bridge,
  token: config.token,
  secrets: secrets.store,
  skillPath,
  mcpUrl: `http://${HOST}:${config.port}/mcp`,
  stdioProxyPath: fileURLToPath(new URL("../../mcp-stdio/bin/aja-mcp.js", import.meta.url)),
  pluginDir: fileURLToPath(new URL("../../../plugin", import.meta.url)),
  webDir,
  logger: true,
});

const scanner = createScanScheduler(core, {
  fetch: globalThis.fetch,
  browser: browserRequest(bridge),
  onError: (e) => app.log.error(e, "scan failed"),
});

const shutdown = async () => {
  scanner.stop();
  await app.close();
  core.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ host: HOST, port: config.port });
scanner.start();
app.log.info(`Hub data dir: ${config.dataDir}`);
app.log.info(`Open http://${HOST}:${config.port}`);
if (secrets.kind === "file") app.log.warn("OS keychain unavailable; API keys are stored in secrets.json (mode 600)");
