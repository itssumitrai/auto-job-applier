import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Entry } from "@napi-rs/keyring";

/** Where API keys live. Never in the database, never sent to the extension or MCP clients. */
export interface SecretStore {
  get(ref: string): string | null;
  set(ref: string, value: string): void;
  delete(ref: string): void;
}

const SERVICE = "auto-job-applier";

/** OS keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux). */
export class KeychainSecretStore implements SecretStore {
  get(ref: string): string | null {
    return new Entry(SERVICE, ref).getPassword();
  }

  set(ref: string, value: string): void {
    new Entry(SERVICE, ref).setPassword(value);
  }

  delete(ref: string): void {
    new Entry(SERVICE, ref).deletePassword();
  }
}

export class MemorySecretStore implements SecretStore {
  private readonly values = new Map<string, string>();

  get(ref: string): string | null {
    return this.values.get(ref) ?? null;
  }

  set(ref: string, value: string): void {
    this.values.set(ref, value);
  }

  delete(ref: string): void {
    this.values.delete(ref);
  }
}

/**
 * Fallback for machines without a usable keychain (e.g. headless Linux): a JSON file readable only by the user.
 */
export class FileSecretStore implements SecretStore {
  constructor(private readonly path: string) {}

  private read(): Record<string, string> {
    if (!existsSync(this.path)) return {};
    return JSON.parse(readFileSync(this.path, "utf8")) as Record<string, string>;
  }

  private write(values: Record<string, string>): void {
    writeFileSync(this.path, JSON.stringify(values), { mode: 0o600 });
  }

  get(ref: string): string | null {
    return this.read()[ref] ?? null;
  }

  set(ref: string, value: string): void {
    this.write({ ...this.read(), [ref]: value });
  }

  delete(ref: string): void {
    const { [ref]: _removed, ...rest } = this.read();
    this.write(rest);
  }
}

/** Uses the OS keychain when it works, otherwise the file store. */
export function createSecretStore(fallbackPath: string): { store: SecretStore; kind: "keychain" | "file" } {
  const keychain = new KeychainSecretStore();
  try {
    const probe = `probe:${process.pid}`;
    keychain.set(probe, "1");
    const ok = keychain.get(probe) === "1";
    keychain.delete(probe);
    if (ok) return { store: keychain, kind: "keychain" };
  } catch {
    // Fall through to the file store.
  }
  return { store: new FileSecretStore(fallbackPath), kind: "file" };
}
