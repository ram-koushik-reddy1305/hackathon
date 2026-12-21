import { describe, expect, it } from "vitest";
import { allergenConflicts, effectiveAllergens, normalizeAllergies } from "@/domain/allergens";
import { dietAllows } from "@/domain/diet";
import { checkDishForUser } from "@/domain/safety";
import type { Dish } from "@/domain/types";

const dish = (over: Partial<Dish>): Dish => ({
  id: "D9999",
  restaurantId: "R999",
  name: "Test Dish",
  vegType: "veg",
  jainFriendly: false,
  spiceLevel: 2,
  allergens: [],
  price: 200,
  prepMinutes: 15,
  rating: 4.2,
  ...over,
});

describe("dietAllows", () => {
  it("vegetarians get veg only, not egg (the Chocolate Brownie trap)", () => {
    expect(dietAllows("veg", dish({ vegType: "veg" })).ok).toBe(true);
    expect(dietAllows("veg", dish({ name: "Chocolate Brownie", vegType: "egg" })).ok).toBe(false);
    expect(dietAllows("veg", dish({ vegType: "nonveg" })).ok).toBe(false);
  });

  it("eggetarians get veg and egg, not meat", () => {
    expect(dietAllows("eggetarian", dish({ vegType: "egg" })).ok).toBe(true);
    expect(dietAllows("eggetarian", dish({ vegType: "nonveg" })).ok).toBe(false);
  });

  it("Jain needs vegetarian AND Jain-friendly", () => {
    expect(dietAllows("jain", dish({ vegType: "veg", jainFriendly: true })).ok).toBe(true);
    expect(dietAllows("jain", dish({ vegType: "veg", jainFriendly: false })).ok).toBe(false);
    expect(dietAllows("jain", dish({ vegType: "egg", jainFriendly: true })).ok).toBe(false);
  });

  it("non-vegetarians can have anything", () => {
    for (const vegType of ["veg", "egg", "nonveg"] as const) expect(dietAllows("nonveg", dish({ vegType })).ok).toBe(true);
  });
});

describe("normalizeAllergies", () => {
  it("maps everyday words to the dataset vocabulary", () => {
    expect(normalizeAllergies(["Peanuts", "tree nut", "Milk", "prawns"]).allergens).toEqual([
      "dairy",
      "peanut",
      "shellfish",
      "tree_nut",
    ]);
  });

  it("treats the ambiguous 'nuts' as both peanut and tree nut", () => {
    expect(normalizeAllergies(["nuts"]).allergens).toEqual(["peanut", "tree_nut"]);
  });

  it("keeps unknown words as avoid-terms instead of dropping them", () => {
    expect(normalizeAllergies(["fish", "soy"])).toEqual({ allergens: ["soy"], avoidTerms: ["fish"] });
  });
});

describe("allergens", () => {
  it("unions declared labels with allergens implied by the name", () => {
    expect(effectiveAllergens({ name: "Paneer Tikka", allergens: [] })).toEqual(["dairy"]);
    expect(effectiveAllergens({ name: "Prawn Curry (Large)", allergens: ["shellfish"] })).toEqual(["shellfish"]);
  });

  it("matches avoid-terms against dish names", () => {
    expect(allergenConflicts({ name: "Fish Fry (Combo)", allergens: [] }, { allergens: [], avoidTerms: ["fish"] })).toEqual([
      "fish",
    ]);
    expect(allergenConflicts({ name: "Shellfish-free Thali", allergens: [] }, { allergens: [], avoidTerms: ["fish"] })).toEqual(
      [],
    );
  });
});

describe("checkDishForUser", () => {
  const veg = { diet: "veg" as const, allergens: ["peanut" as const], avoidTerms: [] };

  it("blocks allergens even when the diet is fine", () => {
    const v = checkDishForUser(dish({ name: "Bhel Puri", allergens: ["peanut"] }), veg);
    expect(v).toMatchObject({ safe: false, code: "ALLERGEN_CONFLICT" });
  });

  it("reports allergen as the code when both rules fail, with both reasons", () => {
    const v = checkDishForUser(dish({ name: "Kung Pao Chicken", vegType: "nonveg", allergens: ["peanut", "soy"] }), veg);
    expect(v.safe).toBe(false);
    if (!v.safe) {
      expect(v.code).toBe("ALLERGEN_CONFLICT");
      expect(v.reasons).toHaveLength(2);
    }
  });

  it("passes a safe dish", () => {
    expect(checkDishForUser(dish({ name: "Masala Dosa" }), veg)).toEqual({ safe: true });
  });
});
