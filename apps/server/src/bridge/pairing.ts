import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { SecretStore } from "@aja/llm";

const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const TOKEN_REF = "extension-token";

/**
 * Pairs the browser extension with the Hub: the web UI shows a short-lived 6-digit code, the user types it into the
 * extension, and the extension receives a long-lived token (kept in the secret store, revocable from Settings).
 */
export class Pairing {
  private code: { value: string; expires: number; attempts: number } | null = null;

  constructor(private readonly secrets: SecretStore) {}

  createCode(now = Date.now()): { code: string; expiresAt: string } {
    const value = String(randomInt(0, 1_000_000)).padStart(6, "0");
    this.code = { value, expires: now + CODE_TTL_MS, attempts: 0 };
    return { code: value, expiresAt: new Date(this.code.expires).toISOString() };
  }

  /** Exchanges a valid code for a fresh extension token. The code is single-use and dies after 5 wrong guesses. */
  redeem(code: string, now = Date.now()): string | null {
    const current = this.code;
    if (!current || now > current.expires) return null;
    if (code.length !== current.value.length || !timingSafeEqual(Buffer.from(code), Buffer.from(current.value))) {
      current.attempts++;
      if (current.attempts >= MAX_ATTEMPTS) this.code = null;
      return null;
    }
    this.code = null;
    const token = randomBytes(32).toString("base64url");
    this.secrets.set(TOKEN_REF, token);
    return token;
  }

  isValidToken(token: string): boolean {
    const stored = this.secrets.get(TOKEN_REF);
    if (!stored || stored.length !== token.length) return false;
    return timingSafeEqual(Buffer.from(stored), Buffer.from(token));
  }

  isPaired(): boolean {
    return this.secrets.get(TOKEN_REF) !== null;
  }

  unpair(): void {
    this.secrets.delete(TOKEN_REF);
  }
}
