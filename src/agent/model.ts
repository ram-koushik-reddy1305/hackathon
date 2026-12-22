import { google } from "@ai-sdk/google";
import { APICallError, type LanguageModelV4 } from "@ai-sdk/provider";

/**
 * Free-tier Gemini models have small per-minute limits, and each model has its
 * own quota. So Genie uses a chain: if one model is rate-limited, overloaded or
 * not offered to this API key, the same request goes to the next. Order is set
 * by GENIE_MODELS.
 */
export const DEFAULT_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite-preview"];

/** Worth trying the next model: rate limits, outages, and models this key can't use (404). */
export function isRetryable(e: unknown): boolean {
  if (APICallError.isInstance(e)) return e.statusCode === 429 || e.statusCode === 404 || (e.statusCode ?? 0) >= 500 || e.isRetryable;
  return /RESOURCE_EXHAUSTED|rate limit|overloaded|NOT_FOUND|503|429|404/i.test(String(e));
}

export interface FallbackModel extends LanguageModelV4 {
  /** The model that answered the most recent call, for logs and evals. */
  lastModelId(): string | null;
}

/** A model that tries each model in turn when the previous one is rate-limited or down. */
export function withFallback(models: LanguageModelV4[]): FallbackModel {
  if (models.length === 0) throw new Error("withFallback needs at least one model");
  const [first] = models;
  let used: string | null = null;
  async function attempt<T>(run: (m: LanguageModelV4) => PromiseLike<T>): Promise<T> {
    let last: unknown;
    for (const m of models) {
      try {
        const result = await run(m);
        used = m.modelId;
        return result;
      } catch (e) {
        last = e;
        if (!isRetryable(e)) throw e;
        console.warn(`[genie] ${m.modelId} unavailable (${APICallError.isInstance(e) ? e.statusCode : "error"}); trying the next model`);
      }
    }
    throw last;
  }
  return {
    specificationVersion: "v4",
    provider: first.provider,
    modelId: models.map((m) => m.modelId).join(" > "),
    supportedUrls: first.supportedUrls,
    doGenerate: (options) => attempt((m) => m.doGenerate(options)),
    doStream: (options) => attempt((m) => m.doStream(options)),
    lastModelId: () => used,
  };
}

export function modelIds(): string[] {
  const fromEnv = process.env.GENIE_MODELS?.split(",").map((s) => s.trim()).filter(Boolean);
  return fromEnv?.length ? fromEnv : DEFAULT_MODELS;
}

export function genieModel(): FallbackModel {
  return withFallback(modelIds().map((id) => google(id) as unknown as LanguageModelV4));
}
