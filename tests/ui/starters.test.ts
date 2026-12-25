/**
 * Genie's starter buttons fit the person: the "for two" one is a biryani they could really order
 * (open now in their city, two within budget, safe for their diet and allergies).
 */
import { describe, expect, it } from "vitest";
import { sharedStarter, suggestionsFor } from "@/app/genie/starters";
import { NOON_IST, newUser } from "../helpers";

describe("the 'for two' starter", () => {
  it("offers paneer biryani to a vegetarian who can have it", async () => {
    const ctx = await newUser({ diet: "veg", allergens: [], city: "Hyderabad", budget: 1500 });
    expect(sharedStarter(NOON_IST, ctx.profile, ctx.catalog)).toBe("Paneer biryani for two");
  });

  it("never offers paneer to someone allergic to dairy", async () => {
    const ctx = await newUser({ diet: "veg", allergens: ["dairy"], city: "Hyderabad", budget: 1500 });
    expect(sharedStarter(NOON_IST, ctx.profile, ctx.catalog)).not.toMatch(/paneer/i);
  });

  it("doesn't name a biryani in a city that has none (Bengaluru, Delhi and Pune)", async () => {
    const ctx = await newUser({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1500 });
    expect(sharedStarter(NOON_IST, ctx.profile, ctx.catalog)).toBe("Something to share for two, under ₹1500");
  });

  it("stays within the budget for two, or says the budget instead of naming a dish", async () => {
    const ctx = await newUser({ diet: "veg", allergens: [], city: "Hyderabad", budget: 150 });
    expect(sharedStarter(NOON_IST, ctx.profile, ctx.catalog)).toBe("Something to share for two, under ₹150");
  });

  it("names a biryani that exists for meat eaters (the data has no plain 'Chicken Biryani')", async () => {
    const ctx = await newUser({ diet: "nonveg", allergens: [], city: "Hyderabad", budget: 2000 });
    expect(sharedStarter(NOON_IST, ctx.profile, ctx.catalog)).toBe("Chicken biryani for two");
  });

  it("is in the lunch starters", async () => {
    const ctx = await newUser({ diet: "veg", allergens: ["dairy"], city: "Bengaluru", budget: 1500 });
    const starters = suggestionsFor(NOON_IST, ctx.profile, ctx.catalog);
    expect(starters).toHaveLength(4);
    expect(starters.join(" ")).not.toMatch(/paneer/i);
  });
});
