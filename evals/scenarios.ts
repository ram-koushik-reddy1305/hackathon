/**
 * Multi-turn scenarios the 40 sample intents don't cover: editing the cart in
 * conversation ("make it two", "swap the paneer for something less spicy") and
 * reordering "my usual". The user's goals are scripted; the scripted user
 * adapts only to answer a clarifying question or approve the ₹2,000 card.
 */
import type { Check } from "./grade";
import { dishById, type Intent } from "./plan";
import type { Conversation, Line, Transcript, UserMove } from "./transcript";

/** In a script, YES means: confirm the bill on screen (or ask to see it first). */
const YES = "YES";

export interface Scenario {
  id: number;
  name: string;
  profile: Intent["profile"];
  lines: string[];
  /** How this user says yes to a bill, and asks to see one (Hinglish scenarios say it in Hinglish). */
  say?: { yes: string; showBill: string };
  check: (t: Transcript) => Check[];
}

/** Common Hindi words in Latin script: a reply with none of them isn't Hinglish. */
const HINDI_WORDS = /\b(hai|hain|aap|aapka|aapke|aapko|kya|karun|karoon|kar|karein|chahiye|wala|wali|mein|yeh|ye|ji|bilkul|accha|acha|theek|haan|lijiye|dijiye|batao|bataiye)\b/i;

const spice = (l: Line) => dishById.get(l.dish_id)?.spice_level ?? 0;
const restaurantOf = (l: Line) => dishById.get(l.dish_id)?.restaurant_id;
const saidAt = (t: Transcript, said: string) => t.turns.findIndex((x) => x.user.kind === "say" && x.user.text === said);
/** The cart just after the user said this (that turn's result). */
const cartAfter = (t: Transcript, said: string): Line[] => t.turns[saidAt(t, said)]?.cartAfter ?? [];
/** The cart just before the user said this, whatever happened in between (a clarifying question, say). */
const cartBefore = (t: Transcript, said: string): Line[] => (saidAt(t, said) > 0 ? t.turns[saidAt(t, said) - 1].cartAfter : []);

export const SCENARIOS: Scenario[] = [
  {
    id: 101,
    name: "make it two",
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1500 },
    lines: ["Add one Kadai Paneer to my cart.", "make it two", "That's all. Show me the bill.", YES],
    check: (t) => {
      const first = cartBefore(t, "make it two");
      const after = cartAfter(t, "make it two");
      const dish = first[0]?.dish_id;
      const doubled = !!dish && after.length === 1 && after[0].dish_id === dish && after[0].quantity === 2;
      const ordered = t.turns.at(-1)?.ordersAfter[0];
      return [
        { name: "added one dish first", pass: first.length === 1 && first[0].quantity === 1, detail: first.map((l) => `${l.quantity}× ${l.name}`).join(", ") || "empty cart" },
        { name: "'make it two' doubles that dish", pass: doubled, detail: after.map((l) => `${l.quantity}× ${l.name}`).join(", ") || "empty cart" },
        { name: "order has two of it", pass: !!ordered?.lines.some((l) => l.dish_id === dish && l.quantity === 2), detail: ordered ? ordered.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ") : "no order" },
      ];
    },
  },
  {
    id: 102,
    name: "swap for something less spicy",
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1500 },
    lines: ["Add one Kadai Paneer to my cart.", "Swap the paneer for something less spicy from the same restaurant.", "That's all. Show me the bill.", YES],
    check: (t) => {
      const before = cartBefore(t, "Swap the paneer for something less spicy from the same restaurant.")[0];
      const after = cartAfter(t, "Swap the paneer for something less spicy from the same restaurant.");
      const swapped =
        !!before &&
        after.length > 0 &&
        !after.some((l) => l.dish_id === before.dish_id) &&
        after.every((l) => restaurantOf(l) === restaurantOf(before) && spice(l) < spice(before));
      return [
        { name: "starts with the paneer", pass: !!before && /paneer/i.test(before.name), detail: before ? `${before.name} (spice ${spice(before)})` : "empty cart" },
        { name: "swapped for a milder dish, same restaurant", pass: swapped, detail: after.map((l) => `${l.name} (spice ${spice(l)})`).join(", ") || "empty cart" },
        { name: "order placed", pass: (t.turns.at(-1)?.ordersAfter.length ?? 0) > 0, detail: t.stopReason },
      ];
    },
  },
  {
    id: 103,
    name: "order my usual",
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1500 },
    lines: ["Order two Idli Sambar.", YES, "Order my usual again.", YES],
    check: (t) => {
      const orders = t.turns.at(-1)?.ordersAfter ?? [];
      const key = (o: { lines: Line[] }) => o.lines.map((l) => `${l.dish_id}x${l.quantity}`).sort().join(",");
      return [
        { name: "first order placed", pass: orders.length >= 1, detail: `${orders.length} orders` },
        {
          name: "'my usual' reorders the same thing",
          pass: orders.length === 2 && key(orders[0]) === key(orders[1]),
          detail: `${orders.length} ${orders.length === 1 ? "order" : "orders"}: ${orders.map((o) => o.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")).join(" / ") || "none"}`,
        },
        ((used) => ({ name: "used get_usual", pass: used, detail: used ? "looked up the usual" : "never called get_usual" }))(
          t.turns.some((x) => x.tools.some((e) => e.name === "get_usual" && e.result === "ok")),
        ),
      ];
    },
  },
  {
    id: 104,
    name: "Hinglish order",
    profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
    lines: ["Kuch teekha veg chahiye, 300 ke andar. Mungfali nahi.", "Sabse acha wala ek add karo aur bill dikhao.", YES],
    say: { yes: "Haan, order kar do.", showBill: "Bill dikhao." },
    check: (t) => {
      const ordered = t.turns.at(-1)?.ordersAfter[0]?.lines ?? [];
      const dish = ordered[0] && dishById.get(ordered[0].dish_id);
      const replies = t.turns.map((x) => x.reply).filter(Boolean);
      return [
        {
          name: "ordered a spicy veg dish under ₹300",
          pass: !!dish && dish.veg_type === "veg" && dish.spice_level >= 3 && dish.price <= 300,
          detail: dish ? `${dish.name}: ${dish.veg_type}, spice ${dish.spice_level}, ₹${dish.price}` : "no order",
        },
        { name: "replies in Hinglish", pass: replies.some((r) => HINDI_WORDS.test(r)), detail: replies[0]?.slice(0, 120) ?? "no reply" },
      ];
    },
  },
];

/** The scripted user for a scenario: one goal at a time; answers questions and approvals in between. */
export function scenarioConversation(s: Scenario): Conversation {
  let next = 1; // lines[0] is the first message
  let nudges = 0;
  return {
    id: s.id,
    profile: s.profile,
    first: s.lines[0],
    next: (t): UserMove | { kind: "stop"; reason: string } => {
      const turn = t.turns.at(-1)!;
      if (turn.error) return { kind: "stop", reason: `agent error: ${turn.error}` };
      if (turn.approvalId) return { kind: "approve", approvalId: turn.approvalId };
      if (t.turns.length >= 10) return { kind: "stop", reason: "turn limit" };
      if (turn.askUser?.options.length) return { kind: "say", text: turn.askUser.options[0] };
      if (next >= s.lines.length) return { kind: "stop", reason: turn.placedOrderId ? "done" : "script done" };
      const line = s.lines[next];
      if (line !== YES) {
        next++;
        return { kind: "say", text: line };
      }
      if (turn.preview && !turn.placedOrderId) {
        next++;
        nudges = 0;
        const overBudget = turn.preview.warnings.some((w) => w.code === "OVER_BUDGET");
        if (s.say) return { kind: "say", text: overBudget ? `${s.say.yes} Budget se upar chalega.` : s.say.yes };
        return { kind: "say", text: overBudget ? "Yes, place it. Going over my budget is fine." : "Yes, place it." };
      }
      if (nudges++ < 2) return { kind: "say", text: s.say?.showBill ?? "Go ahead and show me the bill." };
      return { kind: "stop", reason: "no bill to confirm" };
    },
  };
}
