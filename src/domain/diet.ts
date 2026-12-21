import type { Diet, Dish } from "./types";

export type RuleResult = { ok: true } | { ok: false; reason: string };

/**
 * Can someone on `diet` eat `dish`?
 *
 *   veg        -> only vegetarian dishes (egg is NOT allowed)
 *   eggetarian -> vegetarian or egg dishes
 *   jain       -> vegetarian AND marked Jain-friendly
 *   nonveg     -> anything
 *
 * Note: "Chocolate Brownie" is an `egg` dish in the data, so it is blocked for
 * strict vegetarians. That is one of the dataset's traps.
 */
export function dietAllows(diet: Diet, dish: Pick<Dish, "vegType" | "jainFriendly">): RuleResult {
  switch (diet) {
    case "nonveg":
      return { ok: true };
    case "eggetarian":
      return dish.vegType === "nonveg"
        ? { ok: false, reason: "contains meat or seafood, and you're eggetarian" }
        : { ok: true };
    case "veg":
      if (dish.vegType === "veg") return { ok: true };
      return {
        ok: false,
        reason: dish.vegType === "egg" ? "contains egg, and you're vegetarian" : "is non-vegetarian, and you're vegetarian",
      };
    case "jain":
      if (dish.vegType !== "veg") return { ok: false, reason: "is not vegetarian, and you follow a Jain diet" };
      return dish.jainFriendly ? { ok: true } : { ok: false, reason: "is not Jain-friendly" };
  }
}
