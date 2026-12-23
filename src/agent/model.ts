import { google } from "@ai-sdk/google";
import { APICallError, type LanguageModelV4, type LanguageModelV4CallOptions, type LanguageModelV4StreamPart } from "@ai-sdk/provider";

/**
 * Genie runs on free-tier Gemini, which is fast when it answers and erratic when
 * it doesn't. Measured from GitHub Actions on 22-23 Dec 2026 (scripts/diagnose.ts):
 *
 *   gemini-3.5-flash-lite          plain 2-5 s, with a tool call 2-7 s
 *   gemini-3.1-flash-lite-preview  plain 0.4-0.6 s, with a tool call 1.5-4 s
 *   gemini-3-flash-preview         plain 0.9 s, with a tool call 2 s
 *   gemini-3.6-flash               503 "high demand"
 *   gemini-3.8-flash               503 "high demand", or 80-97 s for a tool call
 *
 * So the chain is ordered by measured speed, every attempt has a deadline for
 * its first real output, and a model that fails sits out for two minutes so
 * the next steps of the same conversation don't wait on it again. Free-tier
 * limits are per model, so each extra model that answers is extra capacity
 * when the first ones are rate-limited. GENIE_MODELS overrides the order
 * without a deploy.
 */
export const DEFAULT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
];

export interface FallbackOptions {
  /** How long a streaming attempt may take to produce its first output. */
  firstOutputMs?: number;
  /** How long a non-streaming attempt may take in total. */
  generateMs?: number;
  /** How long a failed model is skipped. */
  cooldownMs?: number;
}

export class NoAnswerInTime extends Error {
  constructor(modelId: string, ms: number) {
    super(`${modelId} gave no answer within ${ms} ms`);
  }
}

/** Worth trying the next model: rate limits, outages, models this key can't use (404), and deadlines. */
export function isRetryable(e: unknown): boolean {
  if (e instanceof NoAnswerInTime || e instanceof AllModelsFailed) return true;
  if (APICallError.isInstance(e)) return e.statusCode === 429 || e.statusCode === 404 || (e.statusCode ?? 0) >= 500 || e.isRetryable;
  return /RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|rate limit|overloaded|NOT_FOUND|503|429|404/i.test(String(e));
}

/**
 * One line for the logs. Gemini's quota errors bury the useful part (which
 * limit, per minute or per day) at the end of a long message.
 */
export function failureSummary(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  const quota = /limit: (\d+), model: [^,]+, description: ([^.]+)/.exec(text);
  return quota ? `quota: ${quota[2]} (limit ${quota[1]})` : text.slice(0, 120);
}

/** Every model in the chain failed for this call; why each one did. */
export class AllModelsFailed extends Error {
  constructor(readonly failures: Array<{ modelId: string; error: unknown }>) {
    super(`No model could answer: ${failures.map((f) => `${f.modelId} (${failureSummary(f.error)})`).join("; ")}`);
    this.name = "AllModelsFailed";
  }

  /**
   * True when trying again today won't help: some model has used its free daily
   * limit and none is merely over a per-minute one. (The large models' 503s
   * don't change that: they rarely answer anyway.)
   */
  get outOfDailyQuota(): boolean {
    const why = this.failures.map((f) => failureSummary(f.error));
    return why.some((w) => /per day/i.test(w)) && !why.some((w) => /per minute/i.test(w));
  }
}

/** When Gemini's free daily limits reset: midnight Pacific time. */
export function nextQuotaReset(now = new Date()): Date {
  const wall = (timeZone: string) => new Date(now.toLocaleString("en-US", { timeZone }));
  const offsetMs = wall("America/Los_Angeles").getTime() - wall("UTC").getTime(); // -8 h, or -7 h in summer
  const pacific = new Date(now.getTime() + offsetMs); // Pacific wall-clock time, read as UTC
  const midnight = Date.UTC(pacific.getUTCFullYear(), pacific.getUTCMonth(), pacific.getUTCDate() + 1);
  return new Date(midnight - offsetMs);
}

function deadline<T>(work: Promise<T>, ms: number, modelId: string, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new NoAnswerInTime(modelId, ms));
    }, ms);
  });
  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
}

export interface FallbackModel extends LanguageModelV4 {
  /** The model that answered the most recent call, for logs and evals. */
  lastModelId(): string | null;
}

/** Shared across requests in one server instance: which models are sitting out, and until when. */
const coolingUntil = new Map<string, number>();

/** A model that tries each model in turn when the previous one is rate-limited, down or too slow. */
export function withFallback(models: LanguageModelV4[], opts: FallbackOptions = {}): FallbackModel {
  if (models.length === 0) throw new Error("withFallback needs at least one model");
  const { firstOutputMs = 12_000, generateMs = 30_000, cooldownMs = 120_000 } = opts;
  const [first] = models;
  let used: string | null = null;

  async function attempt<T>(
    options: LanguageModelV4CallOptions,
    run: (m: LanguageModelV4, options: LanguageModelV4CallOptions, abort: () => void) => Promise<T>,
  ): Promise<T> {
    const now = Date.now();
    const ready = models.filter((m) => (coolingUntil.get(m.modelId) ?? 0) <= now);
    const resting = models.filter((m) => (coolingUntil.get(m.modelId) ?? 0) > now);
    const failures: Array<{ modelId: string; error: unknown }> = [];
    for (const m of [...ready, ...resting]) {
      const controller = new AbortController();
      const signal = options.abortSignal ? AbortSignal.any([options.abortSignal, controller.signal]) : controller.signal;
      try {
        const result = await run(m, { ...options, abortSignal: signal }, () => controller.abort());
        used = m.modelId;
        coolingUntil.delete(m.modelId);
        return result;
      } catch (e) {
        if (options.abortSignal?.aborted) throw e; // the caller gave up; don't start another model
        if (!isRetryable(e)) throw e;
        failures.push({ modelId: m.modelId, error: e });
        coolingUntil.set(m.modelId, Date.now() + cooldownMs);
        console.warn(`[genie] ${m.modelId} skipped: ${failureSummary(e)}`);
      }
    }
    throw new AllModelsFailed(failures);
  }

  return {
    specificationVersion: "v4",
    provider: first.provider,
    modelId: models.map((m) => m.modelId).join(" > "),
    supportedUrls: first.supportedUrls,
    lastModelId: () => used,

    doGenerate: (options) => attempt(options, (m, o, abort) => deadline(Promise.resolve(m.doGenerate(o)), generateMs, m.modelId, abort)),

    doStream: (options) =>
      attempt(options, async (m, o, abort) => {
        const result = await deadline(Promise.resolve(m.doStream(o)), firstOutputMs, m.modelId, abort);
        // A request can be accepted and then never answered. Wait for the first real
        // output ("stream-start" comes before the model says anything) so a stalled
        // model can still be swapped for the next one.
        const reader = result.stream.getReader();
        const held: LanguageModelV4StreamPart[] = [];
        let finished = false;
        await deadline(
          (async () => {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) {
                finished = true;
                return;
              }
              if (value.type === "error") throw value.error;
              held.push(value);
              if (value.type !== "stream-start") return;
            }
          })(),
          firstOutputMs,
          m.modelId,
          abort,
        );
        const stream = new ReadableStream<LanguageModelV4StreamPart>({
          start(controller) {
            for (const part of held) controller.enqueue(part);
            if (finished) controller.close();
          },
          async pull(controller) {
            const { done, value } = await reader.read();
            if (done) controller.close();
            else controller.enqueue(value);
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        });
        return { ...result, stream };
      }),
  };
}

export function modelIds(): string[] {
  const fromEnv = process.env.GENIE_MODELS?.split(",").map((s) => s.trim()).filter(Boolean);
  return fromEnv?.length ? fromEnv : DEFAULT_MODELS;
}

export function genieModel(): FallbackModel {
  return withFallback(modelIds().map((id) => google(id) as unknown as LanguageModelV4));
}

/** For tests: forget which models are sitting out. */
export function resetModelCooldowns() {
  coolingUntil.clear();
}
