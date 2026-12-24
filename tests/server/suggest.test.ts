import { afterEach, describe, expect, it, vi } from "vitest";
import { baseName, mealAt, suggestDishes, type Weather } from "@/domain/suggest";
import { ops } from "@/server/operations";
import { weatherKind } from "@/server/weather";
import { newUser } from "../helpers";

const ist = (hhmm: string) => new Date(`2026-12-22T${hhmm}:00+05:30`);
const rainy: Weather = { kind: "rainy", temperatureC: 22, summary: "Rain, 22°C" };

describe("time of day and weather", () => {
  it("knows the meal from the time in India", () => {
    expect(mealAt(ist("08:00"))).toBe("breakfast");
    expect(mealAt(ist("13:00"))).toBe("lunch");
    expect(mealAt(ist("17:30"))).toBe("snacks");
    expect(mealAt(ist("20:00"))).toBe("dinner");
    expect(mealAt(new Date("2026-12-22T01:00:00+05:30"))).toBe("late_night");
  });

  it("reads rain, heat and cold from the weather report", () => {
    expect(weatherKind(24, 0, 63)).toBe("rainy");
    expect(weatherKind(24, 0.5, 3)).toBe("rainy");
    expect(weatherKind(35, 0, 0)).toBe("hot");
    expect(weatherKind(12, 0, 1)).toBe("cold");
    expect(weatherKind(25, 0, 2)).toBe("pleasant");
  });
});

describe("suggest_dishes", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("suggests safe, open, affordable dishes, weather first, varied", async () => {
    const ctx = await newUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 400 }, { now: ist("18:00") });
    const { meal, suggestions } = suggestDishes(ctx.catalog, ctx.profile, ctx.now, rainy, 4);
    expect(meal).toBe("snacks");
    expect(suggestions.length).toBe(4);
    for (const s of suggestions) {
      expect(s.dish.safe_for_you).toBe(true);
      expect(s.dish.veg_type).toBe("veg");
      expect(s.dish.allergens).not.toContain("peanut");
      expect(s.dish.price).toBeLessThanOrEqual(400);
    }
    expect(suggestions[0].why).toBe("Hot and comforting for a rainy evening");
    expect(new Set(suggestions.map((s) => baseName(s.dish.name))).size).toBe(suggestions.length);
  });

  it("suggests breakfast dishes in the morning", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Chennai", budget: 600 }, { now: ist("08:30") });
    const { suggestions } = suggestDishes(ctx.catalog, ctx.profile, ctx.now, null, 6);
    expect(suggestions.length).toBeGreaterThan(0);
    const breakfast = ["Idli Sambar", "Masala Dosa", "Mysore Masala Dosa", "Medu Vada", "Rava Upma", "Aloo Paratha", "Millet Khichdi", "Sprouts Chaat", "Vada Pav"];
    for (const s of suggestions) expect(breakfast).toContain(baseName(s.dish.name));
    // Kitchens open at 10:00, so at 8:30 the suggestions say when.
    expect(suggestions[0].restaurant.availability).toMatch(/opens at 10:00/);
  });

  it("only suggests from restaurants open now or opening within two hours", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Mumbai", budget: 1000 }, { now: new Date("2026-12-22T01:00:00+05:30") });
    const { suggestions } = suggestDishes(ctx.catalog, ctx.profile, ctx.now, null, 6);
    for (const s of suggestions) expect(ctx.catalog.restaurantById.get(s.restaurant.id)?.openHours).toBe("18:00-02:00");
  });

  it("works as a tool even when the weather service doesn't answer", async () => {
    vi.stubEnv("TWIGGY_WEATHER", "off");
    const ctx = await newUser({ diet: "jain", city: "Delhi", budget: 500 }, { now: ist("13:00") });
    const r = await ops.suggest_dishes.run(ctx, ops.suggest_dishes.input.parse({}));
    expect(r.weather).toBeNull();
    expect(r.meal).toBe("lunch");
    expect(r.local_time).toBe("13:00");
    expect(r.suggestions.length).toBeGreaterThan(0);
    for (const s of r.suggestions) expect(s.dish.jain_friendly).toBe(true);
    expect(r.next_step).toMatch(/Add nothing to the cart/);
  });
});
