import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PORT, HOST, loadOrCreateToken, resolveDataDir } from "@aja/server/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { bridge, ensureHub } from "./proxy.ts";

// stdout carries the MCP protocol; everything human-readable goes to stderr.
const dataDir = resolveDataDir();
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const port = Number(process.env.AJA_PORT ?? DEFAULT_PORT);
const baseUrl = `http://${HOST}:${port}`;
const tokenPath = join(dataDir, "hub-token");
const token =
  process.env.AJA_TOKEN ??
  (existsSync(tokenPath) ? readFileSync(tokenPath, "utf8").trim() : loadOrCreateToken(dataDir));

try {
  await ensureHub(baseUrl, dataDir);
  await bridge(new StdioServerTransport(), { baseUrl, token });
} catch (error) {
  process.stderr.write(`aja-mcp: ${(error as Error).message}\n`);
  process.exit(1);
}
