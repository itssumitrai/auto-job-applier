import { join } from "node:path";
import { createCore } from "@aja/core";
import { buildApp } from "./app.ts";
import { HOST, loadConfig } from "./config.ts";

const config = loadConfig();
const core = createCore({ dbPath: config.dbPath, filesDir: join(config.dataDir, "files") });
const app = await buildApp({ core, token: config.token, logger: true });

const shutdown = async () => {
  await app.close();
  core.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ host: HOST, port: config.port });
app.log.info(`Hub data dir: ${config.dataDir}`);
