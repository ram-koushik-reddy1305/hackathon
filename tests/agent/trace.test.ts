import type { TextStreamPart, ToolSet } from "ai";
import { describe, expect, it } from "vitest";
import { costUsd } from "@/agent/prices";
import { traceRecorder } from "@/agent/trace";

const part = (p: Record<string, unknown>) => p as unknown as TextStreamPart<ToolSet>;
const perf = (stepTimeMs: number, responseTimeMs: number, toolExecutionMs: Record<string, number> = {}) => ({
  stepTimeMs,
  responseTimeMs,
  timeToFirstOutputMs: 300,
  toolExecutionMs,
});

describe("Genie's trace", () => {
  it("records each step's model, times, tokens and tool calls, with refusal codes", () => {
    let clock = 1_000;
    const record = traceRecorder(1_000, () => "gemini-3.5-flash-lite", () => clock);

    expect(record(part({ type: "start-step" }))).toBeUndefined();
    clock = 1_600;
    record(part({ type: "tool-call", toolCallId: "a", toolName: "search_restaurants", input: {} }));
    record(part({ type: "tool-result", toolCallId: "a", toolName: "search_restaurants", output: { content: [], structuredContent: {} } }));
    record(part({ type: "tool-call", toolCallId: "b", toolName: "add_to_cart", input: {} }));
    record(
      part({
        type: "tool-result",
        toolCallId: "b",
        toolName: "add_to_cart",
        output: { isError: true, content: [{ type: "text", text: "ALLERGEN_CONFLICT: Contains peanut.\nWhat to do: pick another dish." }] },
      }),
    );
    clock = 2_000;
    const afterStep = record(
      part({ type: "finish-step", usage: { inputTokens: 1200, outputTokens: 40 }, performance: perf(1000, 600, { a: 250.4, b: 90 }) }),
    );
    expect(afterStep?.steps).toEqual([
      {
        at: 0,
        ms: 1000,
        modelMs: 600,
        firstOutputMs: 300,
        model: "gemini-3.5-flash-lite",
        tokensIn: 1200,
        tokensOut: 40,
        tools: [
          { name: "search_restaurants", at: 600, ms: 250, status: "ok" },
          { name: "add_to_cart", at: 600, ms: 90, status: "refused", code: "ALLERGEN_CONFLICT" },
        ],
      },
    ]);

    // A question card: the tool is called but waits for the user.
    record(part({ type: "start-step" }));
    record(part({ type: "tool-call", toolCallId: "c", toolName: "ask_user", input: {} }));
    clock = 2_700;
    record(part({ type: "finish-step", usage: { inputTokens: 1300, outputTokens: 20 }, performance: perf(700, 650) }));
    const run = record(part({ type: "finish", totalUsage: {} }));
    expect(run?.ms).toBe(1700);
    expect(run?.steps).toHaveLength(2);
    expect(run?.steps[1]).toMatchObject({ at: 1000, tools: [{ name: "ask_user", ms: null, status: "waiting" }] });
    expect(run?.startedAt).toBe(new Date(1_000).toISOString());
  });

  it("prices a call at list price, and says when it can't", () => {
    expect(costUsd("gemini-3.5-flash-lite", 1_000_000, 100_000)).toBeCloseTo(0.55);
    expect(costUsd("a-model-without-a-price", 10, 10)).toBeNull();
  });
});
