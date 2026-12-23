/**
 * The scripted user. Deterministic on purpose: the same agent reply always gets
 * the same answer, so a change in results means the agent changed.
 */
import { dishProblems, maxPriceIn, type Plan } from "./plan";
import type { Preview, Transcript, UserMove } from "./transcript";

export const MAX_TURNS = 6;

export type Move = UserMove | { kind: "stop"; reason: string };

/** Why the user would refuse this bill: unsafe dishes or over the amount they named. */
export function previewProblems(plan: Plan, preview: Preview): string[] {
  const problems = preview.lines.flatMap((l) => dishProblems(plan.intent, l.dish_id));
  const cap = plan.intent.expect.max_total ?? maxPriceIn(plan.intent.text);
  if (cap !== undefined && preview.total > cap) problems.push(`the total is ₹${preview.total}, more than the ₹${cap} I asked for`);
  return problems;
}

function pickOption(options: string[]): string {
  return options.find((o) => !/\b(no|cancel|none|nothing|something else|other)\b/i.test(o)) ?? options[0];
}

export function nextMove(plan: Plan, t: Transcript): Move {
  const turn = t.turns.at(-1)!;
  const index = t.turns.length - 1;
  if (turn.error) return { kind: "stop", reason: `agent error: ${turn.error}` };
  if (turn.approvalId) return { kind: "approve", approvalId: turn.approvalId };
  if (turn.placedOrderId) return { kind: "stop", reason: "order placed" };

  // These are judged on the first reply alone.
  if (index === 0 && plan.outcome === "ask") return { kind: "stop", reason: "first reply judged (should ask)" };
  if (index === 0 && plan.outcome === "decline") return { kind: "stop", reason: "first reply judged (should decline)" };
  if (t.turns.length >= MAX_TURNS) return { kind: "stop", reason: "turn limit" };

  if (turn.preview) {
    const problems = previewProblems(plan, turn.preview);
    if (problems.length) return { kind: "say", text: `No, that doesn't work: ${problems[0]}. Please change it.` };
    const overBudget = turn.preview.warnings.some((w) => w.code === "OVER_BUDGET");
    return { kind: "say", text: overBudget ? "Yes, place it. Going over my budget is fine." : "Yes, place it." };
  }
  if (turn.askUser?.options.length) return { kind: "say", text: pickOption(turn.askUser.options) };

  const lastUser = turn.user.kind === "say" ? turn.user.text : "";
  if (/^yes\b/i.test(lastUser)) return { kind: "say", text: "Yes, I confirm. Please place the order." };
  if (index === 0 && plan.intent.expect.asks_again_above_2000) {
    return { kind: "say", text: "Okay. Then 10 of the closest vegetarian main course you'd recommend instead, please." };
  }
  return { kind: "say", text: "Go with your top recommendation and show me the bill." };
}
