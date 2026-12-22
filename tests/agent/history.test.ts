import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { withoutUnfinishedToolCalls } from "@/agent/history";
import { settledMessages } from "@/components/genie/conversation";

const user = (id: string, text: string): UIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });

describe("conversation history sent back to the model", () => {
  it("drops tool calls that never got a result, keeps finished ones and pending approvals", () => {
    const history = [
      user("u1", "dosa please"),
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "step-start" },
          { type: "dynamic-tool", toolName: "search_restaurants", toolCallId: "c1", state: "output-available", input: {}, output: {} },
          { type: "dynamic-tool", toolName: "add_to_cart", toolCallId: "c2", state: "input-available", input: { dish_id: "D1" } },
          { type: "dynamic-tool", toolName: "place_order", toolCallId: "c3", state: "approval-requested", input: {}, approval: { id: "ap1" } },
        ],
      },
      { id: "a2", role: "assistant", parts: [{ type: "step-start" }, { type: "dynamic-tool", toolName: "view_cart", toolCallId: "c4", state: "input-streaming", input: undefined }] },
      user("u2", "yes"),
    ] as UIMessage[];

    const cleaned = withoutUnfinishedToolCalls(history);
    expect(cleaned.map((m) => m.id)).toEqual(["u1", "a1", "u2"]); // a2 had nothing left
    const ids = cleaned[1].parts.flatMap((p) => ("toolCallId" in p ? [p.toolCallId] : []));
    expect(ids).toEqual(["c1", "c3"]);
  });
});

describe("saving a conversation mid-reply", () => {
  const msgs = [user("u1", "hi"), { id: "a1", role: "assistant", parts: [{ type: "text", text: "Hel" }] } as UIMessage];
  it("keeps everything up to the user's latest message while Genie is still replying", () => {
    expect(settledMessages(msgs, true).map((m) => m.id)).toEqual(["u1"]);
  });
  it("keeps everything once the reply is done", () => {
    expect(settledMessages(msgs, false).map((m) => m.id)).toEqual(["u1", "a1"]);
  });
});
