import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const DEFAULT_PORT = 4319;
export const HOST = "127.0.0.1";

export interface HubConfig {
  dataDir: string;
  dbPath: string;
  port: number;
  token: string;
}

/** Per-OS application data directory, overridable with `AJA_DATA_DIR`. */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.AJA_DATA_DIR) return env.AJA_DATA_DIR;
  const home = homedir();
  switch (process.platform) {
    case "darwin":
      return join(home, "Library", "Application Support", "auto-job-applier");
    case "win32":
      return join(env.APPDATA ?? join(home, "AppData", "Roaming"), "auto-job-applier");
    default:
      return join(env.XDG_DATA_HOME ?? join(home, ".local", "share"), "auto-job-applier");
  }
}

/** Reads the Hub token, creating a random one (readable only by the user) on first run. */
export function loadOrCreateToken(dataDir: string): string {
  const path = join(dataDir, "hub-token");
  if (existsSync(path)) return readFileSync(path, "utf8").trim();
  const token = randomBytes(32).toString("base64url");
  writeFileSync(path, `${token}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return token;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): HubConfig {
  const dataDir = resolveDataDir(env);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const port = env.AJA_PORT ? Number.parseInt(env.AJA_PORT, 10) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`Invalid AJA_PORT: ${env.AJA_PORT}`);
  return { dataDir, dbPath: join(dataDir, "aja.db"), port, token: env.AJA_TOKEN ?? loadOrCreateToken(dataDir) };
}
