import { APICallError, type LanguageModelV4, type LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";
import { failureSummary, isRetryable, resetModelCooldowns, withFallback } from "@/agent/model";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function failing(id: string, statusCode: number) {
  const error = () => new APICallError({ message: `${id} failed`, url: "https://example.test", requestBodyValues: {}, statusCode });
  return new MockLanguageModelV4({
    modelId: id,
    doGenerate: async () => {
      throw error();
    },
    doStream: async () => {
      throw error();
    },
  });
}

function working(id: string) {
  const parts: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: `hi from ${id}` },
    { type: "text-end", id: "t" },
    { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
  ];
  return new MockLanguageModelV4({
    modelId: id,
    doGenerate: async () => ({ content: [{ type: "text", text: `hi from ${id}` }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }),
    doStream: async () => ({
      stream: new ReadableStream({
        start(c) {
          for (const p of parts) c.enqueue(p);
          c.close();
        },
      }),
    }),
  });
}

/** Accepts the request, says "stream-start", then never answers. */
function stalled(id: string, calls: { n: number }) {
  return new MockLanguageModelV4({
    modelId: id,
    doStream: async () => {
      calls.n++;
      return {
        stream: new ReadableStream({
          start(c) {
            c.enqueue({ type: "stream-start", warnings: [] });
          },
        }),
      };
    },
  });
}

async function streamedText(model: LanguageModelV4): Promise<string> {
  const { stream } = await model.doStream({ prompt: [] } as never);
  let text = "";
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text;
    if (value.type === "text-delta") text += value.delta;
  }
}

beforeEach(() => resetModelCooldowns());

describe("Genie's model chain", () => {
  it("moves on when a model is rate-limited, down or not offered to this key", async () => {
    const model = withFallback([failing("a", 429), failing("b", 404), failing("c", 503), working("d")] as LanguageModelV4[]);
    const out = await model.doGenerate({ prompt: [] } as never);
    expect(out.content[0]).toMatchObject({ text: "hi from d" });
    expect(model.lastModelId()).toBe("d");
  });

  it("stops on errors that another model won't fix", async () => {
    const model = withFallback([failing("a", 400), working("b")] as LanguageModelV4[]);
    await expect(model.doGenerate({ prompt: [] } as never)).rejects.toThrow("a failed");
  });

  it("skips a model that accepts the request but never answers, and rests it for the next call", async () => {
    const calls = { n: 0 };
    const model = withFallback([stalled("slow", calls), working("fast")] as LanguageModelV4[], { firstOutputMs: 50 });
    expect(await streamedText(model)).toBe("hi from fast");
    expect(calls.n).toBe(1);
    // Next step of the same conversation: the stalled model sits out, so no wait.
    const started = Date.now();
    expect(await streamedText(model)).toBe("hi from fast");
    expect(Date.now() - started).toBeLessThan(40);
    expect(calls.n).toBe(1);
  });

  it("classifies errors", () => {
    expect(isRetryable(new Error("RESOURCE_EXHAUSTED: quota"))).toBe(true);
    expect(isRetryable(new Error("This model is currently experiencing high demand"))).toBe(true);
    expect(isRetryable(new Error("Invalid argument"))).toBe(false);
  });
});

describe("failure summaries in the logs", () => {
  it("pulls out which quota ran out", () => {
    const message =
      "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.\n" +
      "* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.";
    expect(failureSummary(new Error(message))).toBe("quota: Generate content requests per day limit exceeded on Free Tier (limit 20)");
    expect(failureSummary(new Error("This model is currently experiencing high demand."))).toBe("This model is currently experiencing high demand.");
  });
});
