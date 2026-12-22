import { isToolUIPart, type UIMessage } from "ai";

/**
 * A reply that was stopped, or a page reloaded mid-turn, can leave tool calls
 * with no result in the history. Model APIs reject a call without its result,
 * which would break every later message in that conversation, so those calls
 * are dropped before the history goes back to the model. Calls waiting on the
 * user's approval are kept: that's how the ₹2,000 confirmation works.
 */
export function withoutUnfinishedToolCalls(messages: UIMessage[]): UIMessage[] {
  return messages
    .map((m) =>
      m.role !== "assistant"
        ? m
        : { ...m, parts: m.parts.filter((p) => !(isToolUIPart(p) && (p.state === "input-streaming" || p.state === "input-available"))) },
    )
    .filter((m) => m.role !== "assistant" || m.parts.some((p) => p.type !== "step-start"));
}
