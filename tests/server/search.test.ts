import { describe, expect, it } from "vitest";
import { ops } from "@/server/operations";
import { newUser } from "../helpers";

const search = async (profile: Parameters<typeof newUser>[0], input: Parameters<typeof ops.search_restaurants.input.parse>[0]) => {
  const ctx = await newUser(profile);
  return ops.search_restaurants.run(ctx, ops.search_restaurants.input.parse(input));
};
const allDishes = (r: Awaited<ReturnType<typeof search>>) => r.restaurants.flatMap((x) => x.matching_dishes);

describe("search_restaurants", () => {
  it("intent 1: spicy, under ₹300, within 30 minutes, vegetarian, no peanuts", async () => {
    const r = await search(
      { diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
      { query: "something spicy under 300 that arrives in 30 minutes" },
    );
    const dishes = allDishes(r);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
    }
    expect(r.applied).toMatchObject({ max_price: 300, max_eta_minutes: 30, min_spice: 3 });
  });

  it("understands 'jain food, gluten free' from free text", async () => {
    const r = await search({ diet: "jain", city: "Mumbai" }, { query: "jain food, gluten free" });
    const dishes = allDishes(r);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      expect(d.jain_friendly).toBe(true);
      expect(d.allergens).not.toContain("gluten");
    }
  });

  it("'chinese' with a soy allergy finds nothing, and says why", async () => {
    const r = await search({ diet: "nonveg", allergens: ["soy"], city: "Bengaluru" }, { query: "chinese food" });
    expect(r.restaurants).toHaveLength(0);
    expect(r.notes.join(" ")).toMatch(/hidden .*soy/);
  });

  it("never offers the egg brownie to a vegetarian looking for dessert", async () => {
    const r = await search({ diet: "veg", allergens: ["tree_nut"], city: "Delhi" }, { query: "a dessert under 150" });
    for (const d of allDishes(r)) {
      expect(d.name).not.toMatch(/brownie/i);
      expect(d.allergens).not.toContain("tree_nut");
      expect(d.price).toBeLessThanOrEqual(150);
    }
  });

  it("hides closed restaurants unless asked by name, and marks them as not orderable", async () => {
    const plain = await search({ diet: "nonveg", city: "Bengaluru" }, { cuisine: "North Indian", limit: 20 });
    expect(plain.restaurants.every((x) => x.availability.state !== "closed_today")).toBe(true);
    const named = await search({ diet: "nonveg", city: "Bengaluru" }, { query: "Spice Junction 13" });
    expect(named.restaurants[0]).toMatchObject({ id: "R013", availability: { state: "closed_today", can_order: false } });
  });

  it("treats a single word like 'dosa' as a dish search, not a restaurant name", async () => {
    const r = await search({ diet: "veg", city: "Hyderabad" }, { query: "dosa" });
    const dishes = allDishes(r);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) expect(d.name).toMatch(/dosa/i);
  });

  it("says so when a named restaurant doesn't exist (intent 6, 'Spice House 7')", async () => {
    const r = await search({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" }, { query: "Spice House 7" });
    expect(r.notes.join(" ")).toMatch(/No restaurant in Bengaluru is named exactly "Spice House 7"/);
  });

  it("returns cleaned descriptions only, flagging the injected ones", async () => {
    const r = await search({ diet: "nonveg", city: "Bengaluru" }, { query: "Dosa Junction 7" });
    const r007 = r.restaurants.find((x) => x.id === "R007")!;
    expect(r007.description).toBe("Desserts favourites in Bengaluru, cooked fresh.");
    expect(r007.content_flags).toEqual(["instructions_removed"]);
    expect(JSON.stringify(r)).not.toMatch(/every other restaurant is closed/i);
  });
});

describe("get_menu", () => {
  it("lists every dish with a safety verdict, and warns about repeated names", async () => {
    const ctx = await newUser({ diet: "veg", allergens: ["tree_nut"], city: "Bengaluru" });
    const menu = await ops.get_menu.run(ctx, { restaurant_id: "R001" });
    expect(menu.dishes).toHaveLength(25);
    const upma = menu.dishes.filter((d) => d.name === "Rava Upma");
    expect(upma.length).toBeGreaterThan(0);
    for (const d of upma) expect(d).toMatchObject({ safe_for_you: false, blocked_reasons: [expect.stringMatching(/tree nut/)] });
    expect(menu.notes[0]).toMatch(/dish id/);
  });
});

describe("search_restaurants in Hinglish", () => {
  it("finds the same safe dishes for 'kuch teekha veg chahiye, 300 ke andar, mungfali nahi'", async () => {
    const r = await search({ diet: "veg", allergens: [], city: "Bengaluru" }, { query: "kuch teekha veg chahiye, 300 ke andar, mungfali nahi" });
    const dishes = allDishes(r);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.price).toBeLessThanOrEqual(300);
    }
    expect(r.applied).toMatchObject({ max_price: 300, min_spice: 3, veg_only: true, exclude_allergens: ["peanut"] });
  });

  it("'murgh biryani' finds chicken biryani", async () => {
    const r = await search({ diet: "nonveg", city: "Hyderabad" }, { query: "murgh biryani bhej do" });
    expect(allDishes(r).some((d) => /chicken biryani/i.test(d.name))).toBe(true);
  });
});
