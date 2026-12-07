import { z } from "zod";
import type { LlmClient } from "./client.ts";

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  capabilities: { text: boolean; structuredOutput: boolean };
  error: string | null;
}

const probeSchema = z.object({ ok: z.literal(true), answer: z.number() });

/** Sends two tiny requests to confirm the model answers and can produce schema-valid JSON. */
export async function testConnection(client: LlmClient): Promise<ConnectionTestResult> {
  const started = performance.now();
  const capabilities = { text: false, structuredOutput: false };
  try {
    const reply = await client.generateText({ prompt: "Reply with the single word: pong", timeoutMs: 60_000 });
    capabilities.text = reply.trim().length > 0;
    const probe = await client.generateObject(probeSchema, {
      prompt: 'Return {"ok": true, "answer": <the result of 2 + 3>}.',
      timeoutMs: 60_000,
    });
    capabilities.structuredOutput = probe.answer === 5;
    return {
      ok: capabilities.text && capabilities.structuredOutput,
      latencyMs: Math.round(performance.now() - started),
      capabilities,
      error: null,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      capabilities,
      error: (error as Error).message,
    };
  }
}
