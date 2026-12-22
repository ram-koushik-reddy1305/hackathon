import { google } from "@ai-sdk/google";
import { APICallError, type LanguageModelV4 } from "@ai-sdk/provider";

/**
 * Free-tier Gemini models have small per-minute limits, and each model has its
 * own quota. So Genie uses a chain: if one model is rate-limited or overloaded,
 * the same request goes to the next. Order is set by GENIE_MODELS.
 */
export const DEFAULT_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];

function isRetryable(e: unknown): boolean {
  if (APICallError.isInstance(e)) return e.statusCode === 429 || (e.statusCode ?? 0) >= 500 || e.isRetryable;
  return /RESOURCE_EXHAUSTED|rate limit|overloaded|503|429/i.test(String(e));
}

/** A model that tries each model in turn when the previous one is rate-limited or down. */
export function withFallback(models: LanguageModelV4[]): LanguageModelV4 {
  if (models.length === 0) throw new Error("withFallback needs at least one model");
  const [first] = models;
  async function attempt<T>(run: (m: LanguageModelV4) => PromiseLike<T>): Promise<T> {
    let last: unknown;
    for (const m of models) {
      try {
        return await run(m);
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
  };
}

export function modelIds(): string[] {
  const fromEnv = process.env.GENIE_MODELS?.split(",").map((s) => s.trim()).filter(Boolean);
  return fromEnv?.length ? fromEnv : DEFAULT_MODELS;
}

export function genieModel(): LanguageModelV4 {
  return withFallback(modelIds().map((id) => google(id) as unknown as LanguageModelV4));
}
