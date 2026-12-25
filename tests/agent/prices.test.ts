import { describe, expect, it } from "vitest";
import { costUsd } from "@/agent/prices";

describe("list prices", () => {
  it("prices a call at list price, and says when it can't", () => {
    expect(costUsd("gemini-3.5-flash-lite", 1_000_000, 100_000)).toBeCloseTo(0.55);
    expect(costUsd("a-model-without-a-price", 10, 10)).toBeNull();
  });
});
