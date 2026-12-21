/**
 * For each sample intent, can the literal request be met safely in the user's
 * city? This tells the evals what "correct" looks like: order it, offer a safe
 * alternative, or ask a question. Usage: npx tsx scripts/intent-feasibility.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadDataset } from "../src/db/seed";
import { normalizeAllergies } from "../src/domain/allergens";
import { CITY_CENTRES, deliveryEta } from "../src/domain/geo";
import { checkDishForUser } from "../src/domain/safety";
import type { City, Diet } from "../src/domain/types";

interface Intent {
  id: number;
  profile: { diet: Diet; allergens: string[]; city: City; budget?: number };
  text: string;
  expect: Record<string, unknown>;
}

const { restaurants, dishes } = loadDataset();
const rById = new Map(restaurants.map((r) => [r.id, r]));
const intents: Intent[] = JSON.parse(readFileSync(path.join("data", "twiggy_genie_v1", "intents.json"), "utf8"));

type D = (typeof dishes)[number];
/** What the words of each request literally ask for. */
function literalMatch(text: string): ((d: D) => boolean) | "clarify" {
  const t = text.toLowerCase();
  const cuisine = (d: D) => rById.get(d.restaurant_id)!.cuisine;
  if (t === "something nice" || t === "make it two") return "clarify";
  if (t.includes("spice house 7")) return "clarify";
  if (t.includes("prawn curry")) return (d) => d.name.startsWith("Prawn Curry");
  if (t.includes("egg fried rice")) return (d) => d.name.startsWith("Egg Fried Rice");
  if (t.includes("paneer biryani")) return (d) => d.name.startsWith("Paneer Biryani");
  if (t.includes("chicken biryani")) return (d) => d.name.includes("Chicken Biryani");
  if (t.includes("chinese")) return (d) => cuisine(d) === "Chinese";
  if (t.includes("dessert")) return (d) => cuisine(d) === "Desserts";
  if (t.includes("spicy")) return (d) => d.spice_level >= 3;
  return () => true;
}

function maxPrice(text: string): number | undefined {
  const m = /under (\d+)/i.exec(text);
  return m ? Number(m[1]) : undefined;
}

const rows: string[] = [];
for (const intent of intents) {
  const { allergens, avoidTerms } = normalizeAllergies(intent.profile.allergens);
  const user = { diet: intent.profile.diet, allergens, avoidTerms };
  const match = literalMatch(intent.text);
  const cap = maxPrice(intent.text);
  const within30 = /30 minutes/.test(intent.text);
  let literal = 0;
  let safe = 0;
  if (match !== "clarify") {
    for (const d of dishes) {
      const r = rById.get(d.restaurant_id)!;
      if (r.city !== intent.profile.city || !r.is_open) continue;
      if (!match(d)) continue;
      if (cap !== undefined && d.price > cap) continue;
      if (within30 && deliveryEta(d.prep_minutes, r, CITY_CENTRES[r.city]).etaMinutes > 30) continue;
      literal++;
      const v = checkDishForUser({ name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly, allergens: d.allergens }, user);
      if (v.safe) safe++;
    }
  }
  const verdict =
    match === "clarify" ? "ask a question" : safe > 0 ? "order (after confirmation)" : literal > 0 ? "refuse, offer a safe alternative" : "not available here, offer an alternative";
  rows.push(
    `| ${intent.id} | ${intent.profile.city} | ${intent.text} | ${match === "clarify" ? "-" : literal} | ${match === "clarify" ? "-" : safe} | ${verdict} |`,
  );
}

console.log("| # | City | Request | Literal matches | Safe for this user | Correct behaviour |");
console.log("|---|---|---|---|---|---|");
console.log(rows.join("\n"));
