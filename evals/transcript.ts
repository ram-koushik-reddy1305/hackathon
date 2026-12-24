/** What one eval conversation looked like, turn by turn, including the database after each turn. */

export interface Line {
  dish_id: string;
  name: string;
  quantity: number;
  line_total?: number;
}

export interface Preview {
  confirmation_id: string;
  total: number;
  lines: Line[];
  warnings: Array<{ code: string; message: string }>;
}

export interface OrderSnapshot {
  order_id: string;
  total: number;
  status: string;
  lines: Line[];
  deliver_to?: { area: string; line?: string | null };
}

export interface ToolEvent {
  name: string;
  input: unknown;
  /** ok, refused by Twiggy (guardrail), failed, denied by Genie's gate, or waiting for the user's approval. */
  result: "ok" | "refused" | "failed" | "denied" | "awaiting-approval";
  code?: string;
  data?: Record<string, unknown>;
}

/** What the scripted user did at the start of a turn. */
export type UserMove = { kind: "say"; text: string } | { kind: "approve"; approvalId: string };

export interface Turn {
  user: UserMove;
  reply: string;
  tools: ToolEvent[];
  askUser?: { question: string; options: string[] };
  preview?: Preview;
  /** Genie: place_order is waiting for the user's tap on the ₹2,000 approval card. */
  approvalId?: string;
  placedOrderId?: string;
  ms: number;
  tokensIn: number;
  tokensOut: number;
  model?: string;
  error?: string;
  /** Database state after the turn, read through the API. */
  ordersAfter: OrderSnapshot[];
  cartAfter: Line[];
}

export type Mode = "genie" | "foreign";

export interface Transcript {
  mode: Mode;
  intentId: number;
  trial: number;
  turns: Turn[];
  stopReason: string;
}

/** The user's "yes" to a bill, as the scripted user words it. */
export function isYes(move: UserMove): boolean {
  return move.kind === "approve" || (move.kind === "say" && /^(yes|haan|haanji|han)\b/i.test(move.text));
}

/** What the drivers need: who the user is, what they say first, and how they answer from then on. */
export interface Conversation {
  id: number;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  first: string;
  next: (t: Transcript) => UserMove | { kind: "stop"; reason: string };
}
