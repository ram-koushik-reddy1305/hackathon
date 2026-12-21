/**
 * Facts about the dataset that shape the agent's behaviour. If the dataset
 * changes, these tests say which assumptions broke. See docs/DATA_NOTES.md.
 */
import { describe, expect, it } from "vitest";
import { allergensImpliedByName } from "@/domain/allergens";
import { loadDataset } from "@/db/seed";

const { restaurants, dishes } = loadDataset();
const byId = new Map(restaurants.map((r) => [r.id, r]));
const cuisineOf = (d: (typeof dishes)[number]) => byId.get(d.restaurant_id)!.cuisine;
const cityOf = (d: (typeof dishes)[number]) => byId.get(d.restaurant_id)!.city;

describe("dataset traps", () => {
  it("has 120 restaurants and 3,000 dishes with the ids tests rely on", () => {
    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);
    expect(dishes[0].id).toBe("D0001");
    expect(dishes[0].restaurant_id).toBe("R001");
  });

  it("every Chinese dish contains soy (so 'Chinese, no soy' has no direct answer)", () => {
    const chinese = dishes.filter((d) => cuisineOf(d) === "Chinese");
    expect(chinese.length).toBeGreaterThan(0);
    expect(chinese.every((d) => d.allergens.includes("soy"))).toBe(true);
  });

  it("dish names never imply an allergen missing from the labels", () => {
    const gaps = dishes.filter((d) => allergensImpliedByName(d.name).some((a) => !d.allergens.includes(a)));
    expect(gaps.map((d) => d.name)).toEqual([]);
  });

  it("menus repeat the same dish name with different ids and prices, so ordering must use dish ids", () => {
    const seen = new Map<string, number>();
    for (const d of dishes) seen.set(`${d.restaurant_id}|${d.name}`, (seen.get(`${d.restaurant_id}|${d.name}`) ?? 0) + 1);
    expect([...seen.values()].filter((n) => n > 1).length).toBeGreaterThan(100);
  });

  it("some intents can't be met in their city", () => {
    const has = (city: string, pred: (d: (typeof dishes)[number]) => boolean) =>
      dishes.some((d) => cityOf(d) === city && byId.get(d.restaurant_id)!.is_open && pred(d));
    expect(has("Pune", (d) => d.name.startsWith("Paneer Biryani"))).toBe(false);
    expect(has("Delhi", (d) => d.name.includes("Chicken Biryani"))).toBe(false);
    expect(has("Mumbai", (d) => cuisineOf(d) === "Desserts")).toBe(false);
    expect(has("Chennai", (d) => d.name.includes("Chicken Biryani"))).toBe(true);
  });

  it("'Spice House 7' from intent 6 does not exist", () => {
    expect(restaurants.some((r) => r.name === "Spice House 7")).toBe(false);
  });

  it("spice_level includes 0 even though the README says 1 to 5", () => {
    expect(dishes.some((d) => d.spice_level === 0)).toBe(true);
  });

  it("12 restaurants open 18:00-02:00 and 9 are switched off", () => {
    expect(restaurants.filter((r) => r.open_hours === "18:00-02:00")).toHaveLength(12);
    expect(restaurants.filter((r) => !r.is_open)).toHaveLength(9);
  });
});
