import { availability } from "@/domain/hours";
import { checkDishForUser } from "@/domain/safety";
import type { Catalog } from "@/domain/search";
import { suggestDishes } from "@/domain/suggest";
import type { DinerProfile } from "@/domain/types";

/** "Good morning" and so on, by the time in India. */
export function greetingFor(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(now));
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : hour >= 17 && hour < 22 ? "Good evening" : "Hungry late";
}

/**
 * Starter prompts for this person, now: the time of day in India, their diet and budget, and one or two
 * dishes that are actually open, safe for them and within budget in their city right now (the same
 * ranking as suggest_dishes, without the weather).
 */
export function suggestionsFor(now: Date, profile: DinerProfile, catalog: Catalog): string[] {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(now));
  const under = (n: number) => Math.min(n, profile.budget);
  const shared = sharedStarter(now, profile, catalog);
  const local = suggestDishes(catalog, profile, now, null, 2).suggestions.map(
    (s) => `${s.dish.name.replace(/\s*\([^)]*\)$/, "")} from ${s.restaurant.name}`,
  );
  const pick = (i: number, fallback: string) => local[i] ?? fallback;
  const now_ = "What should I eat right now?";
  if (hour >= 5 && hour < 11) return [now_, pick(0, "Idli or dosa for breakfast"), `Something quick under ₹${under(250)}`, "Kuch halka sa nashta chahiye"];
  if (hour >= 11 && hour < 16) return [now_, pick(0, `A light lunch under ₹${under(300)}`), shared, `Kuch teekha chahiye, ${under(300)} ke andar`];
  if (hour >= 16 && hour < 19) return [now_, pick(0, "Something crispy for chai time"), pick(1, "Chaat, not too spicy"), `Dessert under ₹${under(250)}`];
  if (hour >= 19 && hour < 23) return [now_, pick(0, `Something light for dinner under ₹${under(300)}`), shared, "Kuch acha sa dinner chahiye"];
  return [now_, pick(0, "Late-night biryani"), `Dessert under ₹${under(250)}`, "Kuch bhi jo jaldi aaye"];
}

/** Biryanis to suggest sharing, by diet, best first: the words in the dish's name, and how to say it. */
const SHARED: Record<DinerProfile["diet"], Array<[string, string]>> = {
  nonveg: [["chicken biryani", "Chicken biryani"], ["mutton biryani", "Mutton biryani"], ["veg dum biryani", "Veg biryani"]],
  eggetarian: [["egg biryani", "Egg biryani"], ["paneer biryani", "Paneer biryani"], ["veg dum biryani", "Veg biryani"]],
  veg: [["paneer biryani", "Paneer biryani"], ["veg dum biryani", "Veg biryani"]],
  jain: [],
};

/**
 * The "for two" starter at lunch and dinner: a biryani this person could really order now, two portions
 * within their budget, from a restaurant open in their city, and safe for their diet and allergies
 * (paneer is dairy, so a dairy allergy rules out paneer biryani). Jain diets get a thali; with nothing
 * that fits, a plain prompt with their budget.
 */
export function sharedStarter(now: Date, profile: DinerProfile, catalog: Catalog): string {
  if (profile.diet === "jain") return "A Jain-friendly thali";
  const open = catalog.restaurants.filter((r) => r.city === profile.city && availability(r, now).state === "open");
  for (const [words, label] of SHARED[profile.diet] ?? []) {
    const fits = open.some((r) =>
      (catalog.dishesByRestaurant.get(r.id) ?? []).some(
        (d) => d.name.toLowerCase().includes(words) && d.price * 2 <= profile.budget && checkDishForUser(d, profile).safe,
      ),
    );
    if (fits) return `${label} for two`;
  }
  return `Something to share for two, under ₹${profile.budget}`;
}
