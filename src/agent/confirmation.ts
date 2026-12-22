/**
 * Genie's confirmation gate, in code. The model can *ask* to place an order,
 * but the AI SDK only runs place_order when this policy says so:
 *
 *   - the confirmation_id must come from a preview_order result in this chat,
 *   - the user's latest message must be an explicit yes, sent AFTER that preview,
 *   - orders above ₹2,000 need one more explicit approval (an approval card).
 *
 * The MCP server enforces its own rules too (valid id, acknowledgements), so
 * this is a second, independent lock.
 *
 * Pure functions with no server imports: the chat UI reuses isExplicitYes/No
 * to turn a typed "yes" into a click on a pending approval card.
 */

const YES = [
  /^(yes|yeah|yea|yep|yup|ya|sure|ok|okay|k|confirm|confirmed|correct|right|perfect|great|done)\b/,
  /^(go ahead|do it|place it|place the order|order it|book it|send it|sounds good|please do|go for it|let'?s do it)\b/,
  /^(haan|haa|ha|han|hanji|haanji|ji|ji haan|bilkul|theek hai|thik hai|thik h|chalega|kar do|kardo|order kar do|order karo|place kar do)\b/,
];
const NO = /\b(no|nope|nah|not|don'?t|do not|cancel|wait|stop|hold on|change|nahi|nahin|na|mat|ruko|rehne do)\b/;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "yes", "Yes, place it!", "haan kar do" -> true. "yes but change it", "no" -> false. */
export function isExplicitYes(text: string): boolean {
  const t = normalize(text);
  if (!t || NO.test(t)) return false;
  return YES.some((re) => re.test(t));
}

export function isExplicitNo(text: string): boolean {
  const t = normalize(text);
  return /^(no|nope|nah|cancel|stop|don'?t|nahi|nahin|mat|rehne do)\b/.test(t);
}

/* ------------------------------------------------------------------ */

interface MinimalMessage {
  role: string;
  content: unknown;
}

function textOf(m: MinimalMessage): string {
  if (typeof m.content === "string") return m.content;
  if (Array.isArray(m.content)) {
    return m.content
      .map((p) => (p && typeof p === "object" && "text" in p && typeof p.text === "string" ? p.text : ""))
      .join(" ");
  }
  return "";
}

export type ApprovalDecision =
  | { type: "approved" }
  | { type: "denied"; reason: string }
  | { type: "user-approval"; reason: string };

/**
 * Decide whether place_order may run.
 * `messages` are the model messages for the step that produced the call.
 */
export function placeOrderDecision(
  messages: readonly MinimalMessage[],
  input: { confirmation_id?: unknown; acknowledge?: unknown },
): ApprovalDecision {
  const id = typeof input.confirmation_id === "string" ? input.confirmation_id : "";
  const previewIndex = id
    ? messages.findIndex((m) => m.role === "tool" && JSON.stringify(m.content).includes(id))
    : -1;
  if (previewIndex < 0) {
    return { type: "denied", reason: "No preview with this confirmation_id was shown in this chat. Call preview_order and show it to the user first." };
  }
  let lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") { lastUser = i; break; }
  if (lastUser < previewIndex || !isExplicitYes(textOf(messages[lastUser]))) {
    return { type: "denied", reason: "The user hasn't explicitly confirmed this preview yet. Show the preview and ask them to confirm; don't place the order until they say yes." };
  }
  const ack = Array.isArray(input.acknowledge) ? input.acknowledge : [];
  if (ack.includes("HIGH_VALUE")) {
    return { type: "user-approval", reason: "This order is above ₹2,000, so it needs one more confirmation." };
  }
  return { type: "approved" };
}
