import { allergenConflicts } from "./allergens";
import { dietAllows } from "./diet";
import type { DinerProfile, Dish } from "./types";

export type DishVerdict =
  | { safe: true }
  | { safe: false; code: "ALLERGEN_CONFLICT" | "DIET_VIOLATION"; reasons: string[] };

/**
 * The single place that decides whether a user may order a dish.
 * Search, menus, add_to_cart, preview_order and place_order all call this,
 * so the rule cannot drift between entry points.
 */
export function checkDishForUser(
  dish: Pick<Dish, "name" | "vegType" | "jainFriendly" | "allergens">,
  user: Pick<DinerProfile, "diet" | "allergens" | "avoidTerms">,
): DishVerdict {
  const reasons: string[] = [];
  const hits = allergenConflicts(dish, user);
  if (hits.length > 0) reasons.push(`contains ${hits.map(pretty).join(", ")}, which you're allergic to or avoiding`);
  const diet = dietAllows(user.diet, dish);
  if (!diet.ok) reasons.push(diet.reason);
  if (reasons.length === 0) return { safe: true };
  // Allergens are the more serious problem, so they decide the code.
  return { safe: false, code: hits.length > 0 ? "ALLERGEN_CONFLICT" : "DIET_VIOLATION", reasons };
}

function pretty(allergen: string): string {
  return allergen.replace(/_/g, " ");
}
