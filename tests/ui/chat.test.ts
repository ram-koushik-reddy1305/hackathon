import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { friendlyError, saidNothing } from "@/components/genie/genie-chat";

describe("what the chat says when a reply goes wrong", () => {
  it("shows the chat route's own sentence, not a generic one (busy, out of quota)", () => {
    const quota =
      "Genie has used up today's free AI quota. It resets at 13:30 IST. Assistants you connect to Twiggy (see Connect) can still search and order.";
    expect(friendlyError(new Error(quota))).toBe(quota);
    expect(friendlyError(new Error("Genie's AI service is busy right now. Please try again in a moment."))).toMatch(/busy right now/);
  });

  it("reads Twiggy's JSON error body, and stays generic for anything technical", () => {
    expect(friendlyError(new Error(JSON.stringify({ error: { code: "RATE_LIMITED", message: "You're sending messages faster than Genie can answer them." } })))).toBe(
      "You're sending messages faster than Genie can answer them.",
    );
    expect(friendlyError(new Error("Failed to fetch"))).toBe("The connection dropped.");
    expect(friendlyError(new Error("TypeError: x is undefined\n    at foo (bar.js:1:2)"))).toBe("Something went wrong while Genie was replying.");
    expect(friendlyError(new Error("<html><body>502 Bad Gateway</body></html>"))).toBe("Something went wrong while Genie was replying.");
  });
});

const tool = (name: string, extra: Record<string, unknown> = {}) =>
  ({ type: "dynamic-tool", toolName: name, toolCallId: `c_${name}`, state: "output-available", input: {}, output: { structuredContent: {} }, ...extra }) as never;
const reply = (parts: UIMessage["parts"]): UIMessage => ({ id: "a1", role: "assistant", parts });

describe("a reply that ended without saying anything", () => {
  it("is one with only tool calls and no words, card, bill or order", () => {
    expect(saidNothing(reply([tool("search_restaurants"), tool("search_restaurants")]))).toBe(true);
    expect(saidNothing(reply([]))).toBe(true);
  });

  it("isn't one with words, a question card, a bill or anything about placing the order", () => {
    expect(saidNothing(reply([tool("search_restaurants"), { type: "text", text: "Nothing safe here. Something else?" }]))).toBe(false);
    expect(saidNothing(reply([tool("ask_user", { input: { question: "Which one?", options: ["A", "B"] } })]))).toBe(false);
    expect(saidNothing(reply([tool("preview_order")]))).toBe(false);
    expect(saidNothing(reply([tool("place_order", { state: "approval-requested" })]))).toBe(false);
  });

  it("is never the user's own message", () => {
    expect(saidNothing({ id: "u1", role: "user", parts: [] })).toBe(false);
  });
});
