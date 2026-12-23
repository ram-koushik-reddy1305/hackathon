/**
 * Keeps the eval runner's own model calls under a per-minute limit.
 *
 * Free-tier Gemini limits requests per minute per project. The generic agent
 * makes several model calls per turn (one per tool step), so two conversations
 * at once could burst past the limit; the fallback chain then skipped every
 * model in turn, and runs ended as "quota" errors rather than as results
 * (eval run 2). Pacing the calls turns those failures into waiting.
 */
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { sleep } from "./api";

let perMinute = 0;
const recent: number[] = [];

/** 0 turns pacing off. */
export function setPace(callsPerMinute: number) {
  perMinute = Math.max(0, callsPerMinute);
}

async function takeSlot(): Promise<void> {
  if (!perMinute) return;
  for (;;) {
    const now = Date.now();
    while (recent.length && now - recent[0] >= 60_000) recent.shift();
    if (recent.length < perMinute) {
      recent.push(now);
      return;
    }
    await sleep(60_000 - (now - recent[0]) + 100);
  }
}

/** The same model, but every call waits for a slot first. */
export function paced<M extends LanguageModelV4>(model: M): M {
  return {
    ...model,
    doGenerate: async (options) => {
      await takeSlot();
      return model.doGenerate(options);
    },
    doStream: async (options) => {
      await takeSlot();
      return model.doStream(options);
    },
  };
}
