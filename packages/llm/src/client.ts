import {
  APICallError,
  generateText,
  type LanguageModel,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
  UnsupportedFunctionalityError,
} from "ai";
import { z } from "zod";

export interface GenerateOptions {
  system?: string;
  prompt: string;
  /** Abort long calls; resume parsing on a slow local model can take a while. */
  timeoutMs?: number;
}

export interface LlmClient {
  /** Returns a value validated against `schema`, using native structured output when the model supports it. */
  generateObject<T>(schema: z.ZodType<T>, options: GenerateOptions): Promise<T>;
  generateText(options: GenerateOptions): Promise<string>;
}

export class LlmOutputError extends Error {
  constructor(
    message: string,
    readonly raw: string,
  ) {
    super(message);
    this.name = "LlmOutputError";
  }
}

/** Pulls the first JSON object out of a reply that may wrap it in prose or a code fence. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new SyntaxError("No JSON object found");
  return JSON.parse(candidate.slice(start, end + 1));
}

const DEFAULT_TIMEOUT_MS = 180_000;

/**
 * True when the model answered but native structured output didn't work (bad JSON, unsupported response format),
 * so prompting for JSON may still succeed. Network and auth failures are not retried this way.
 */
function shouldFallBackToPrompt(error: unknown): boolean {
  return (
    NoObjectGeneratedError.isInstance(error) ||
    NoOutputGeneratedError.isInstance(error) ||
    UnsupportedFunctionalityError.isInstance(error) ||
    (APICallError.isInstance(error) && (error.statusCode === 400 || error.statusCode === 422)) ||
    error instanceof SyntaxError ||
    (error as Error).name === "ZodError"
  );
}

export function createLlmClient(model: LanguageModel): LlmClient {
  async function text({ system, prompt, timeoutMs = DEFAULT_TIMEOUT_MS }: GenerateOptions): Promise<string> {
    const result = await generateText({ model, system, prompt, abortSignal: AbortSignal.timeout(timeoutMs) });
    return result.text;
  }

  /**
   * Fallback for models without native structured output: ask for JSON in the prompt, validate with Zod, and
   * give the model one chance to repair its answer using the validation errors.
   */
  async function viaPrompt<T>(schema: z.ZodType<T>, options: GenerateOptions): Promise<T> {
    const jsonSchema = JSON.stringify(z.toJSONSchema(schema));
    const instructions = `Respond with a single JSON object only, no prose, matching this JSON Schema:\n${jsonSchema}`;
    let prompt = `${options.prompt}\n\n${instructions}`;
    let raw = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      raw = await text({ ...options, prompt });
      let problem: string;
      try {
        const parsed = schema.safeParse(extractJson(raw));
        if (parsed.success) return parsed.data;
        problem = JSON.stringify(parsed.error.issues.slice(0, 20));
      } catch (error) {
        problem = (error as Error).message;
      }
      prompt = `${options.prompt}\n\n${instructions}\n\nYour previous reply was invalid (${problem}). Previous reply:\n${raw}\n\nReturn corrected JSON only.`;
    }
    throw new LlmOutputError("Model did not return valid JSON for the requested schema", raw);
  }

  return {
    generateText: text,

    async generateObject<T>(schema: z.ZodType<T>, options: GenerateOptions): Promise<T> {
      const { system, prompt, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
      try {
        const result = await generateText({
          model,
          system,
          prompt,
          output: Output.object({ schema }),
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return schema.parse(result.output);
      } catch (error) {
        if (!shouldFallBackToPrompt(error)) throw error;
        return viaPrompt(schema, options);
      }
    },
  };
}
