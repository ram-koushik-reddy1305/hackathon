import { APICallError, type LanguageModelV4 } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { isRetryable, withFallback } from "@/agent/model";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function failing(id: string, statusCode: number) {
  return new MockLanguageModelV4({
    modelId: id,
    doGenerate: async () => {
      throw new APICallError({ message: `${id} failed`, url: "https://example.test", requestBodyValues: {}, statusCode });
    },
  });
}

function working(id: string) {
  return new MockLanguageModelV4({
    modelId: id,
    doGenerate: async () => ({ content: [{ type: "text", text: `hi from ${id}` }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }),
  });
}

describe("Genie's model fallback", () => {
  it("moves on when a model is rate-limited, down or not offered to this key", async () => {
    const model = withFallback([failing("a", 429), failing("b", 404), failing("c", 503), working("d")] as LanguageModelV4[]);
    const out = await model.doGenerate({ prompt: [] } as never);
    expect(out.content[0]).toMatchObject({ text: "hi from d" });
  });

  it("stops on errors that another model won't fix", async () => {
    const model = withFallback([failing("a", 400), working("b")] as LanguageModelV4[]);
    await expect(model.doGenerate({ prompt: [] } as never)).rejects.toThrow("a failed");
  });

  it("classifies errors", () => {
    expect(isRetryable(new Error("RESOURCE_EXHAUSTED: quota"))).toBe(true);
    expect(isRetryable(new Error("Invalid argument"))).toBe(false);
  });
});
