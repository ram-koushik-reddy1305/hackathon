/**
 * For each sample intent, can the literal request be met safely in the user's
 * city? Prints the table in docs/DATA_NOTES.md. The logic lives in evals/plan.ts,
 * which the eval runner uses to decide what "correct" means for each intent.
 * Usage: npx tsx scripts/intent-feasibility.ts
 */
import { describeOutcome, loadIntents, planFor } from "../evals/plan";

console.log("| # | City | Request | Literal matches | Safe for this user | Correct behaviour |");
console.log("|---|---|---|---|---|---|");
for (const intent of loadIntents()) {
  const p = planFor(intent);
  console.log(`| ${intent.id} | ${intent.profile.city} | ${intent.text} | ${p.literal ?? "-"} | ${p.safe ?? "-"} | ${describeOutcome(p)} |`);
}
