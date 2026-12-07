import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";

export interface HubTarget {
  baseUrl: string;
  token: string;
}

async function isHealthy(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Starts the Hub in the background (logging to the data dir) unless it is already running. */
export async function ensureHub(baseUrl: string, dataDir: string, timeoutMs = 20_000): Promise<void> {
  if (await isHealthy(baseUrl)) return;
  const serverMain = fileURLToPath(import.meta.resolve("@aja/server/main"));
  const log = openSync(join(dataDir, "hub.log"), "a");
  // Resolve tsx from this package so the Hub starts regardless of the MCP client's working directory.
  const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), serverMain], {
    detached: true,
    stdio: ["ignore", log, log],
    env: process.env,
  });
  child.unref();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isHealthy(baseUrl)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Hub did not start within ${timeoutMs / 1000}s; see ${join(dataDir, "hub.log")}`);
}

/** Pipes JSON-RPC messages between a local transport (stdio) and the Hub's Streamable HTTP endpoint. */
export async function bridge(local: Transport, { baseUrl, token }: HubTarget): Promise<void> {
  const remote = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });

  local.onmessage = (message) => {
    remote.send(message).catch((error: Error) => {
      process.stderr.write(`aja-mcp: forwarding failed: ${error.message}\n`);
      // Answer the request so the client doesn't hang waiting.
      if ("id" in message && message.id !== undefined) {
        void local.send({
          jsonrpc: "2.0",
          id: message.id,
          error: { code: -32000, message: `Auto Job Applier Hub unreachable: ${error.message}` },
        });
      }
    });
  };
  remote.onmessage = (message) => void local.send(message);
  local.onclose = () => void remote.close();
  remote.onerror = (error) => process.stderr.write(`aja-mcp: ${error.message}\n`);

  await remote.start();
  await local.start();
}
