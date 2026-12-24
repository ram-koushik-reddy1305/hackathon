import { availability } from "./hours";
import { checkDishForUser } from "./safety";
import { describeAvailability, dishView, type Catalog } from "./search";
import type { DinerProfile, Dish } from "./types";

/**
 * What to suggest when the user hasn't said what they want: dishes that fit
 * the time of day in India and the weather where they are, from restaurants
 * open now or within two hours, that are safe for them and within their usual
 * budget.
 * Pure: the weather is passed in (see src/server/weather.ts).
 */

export type Meal = "breakfast" | "lunch" | "snacks" | "dinner" | "late_night";
export type WeatherKind = "rainy" | "hot" | "cold" | "pleasant";
type Tag = Meal | "dessert";

export interface Weather {
  kind: WeatherKind;
  temperatureC: number;
  summary: string;
}

/** The 46 dishes on Twiggy's menus, by the meals they suit and the weather they're good for. */
const TAGS: Record<string, { meals: Tag[]; good?: WeatherKind[] }> = {
  "Idli Sambar": { meals: ["breakfast"], good: ["rainy", "cold"] },
  "Masala Dosa": { meals: ["breakfast", "snacks", "dinner"], good: ["rainy"] },
  "Mysore Masala Dosa": { meals: ["breakfast", "snacks", "dinner"], good: ["rainy"] },
  "Medu Vada": { meals: ["breakfast", "snacks"], good: ["rainy"] },
  "Rava Upma": { meals: ["breakfast"] },
  "Aloo Paratha": { meals: ["breakfast", "lunch"], good: ["cold"] },
  "Millet Khichdi": { meals: ["breakfast", "dinner"], good: ["rainy", "cold"] },
  "Sprouts Chaat": { meals: ["breakfast", "snacks"], good: ["hot"] },
  "Lemon Rice": { meals: ["lunch"], good: ["hot"] },
  "Jeera Rice": { meals: ["lunch", "dinner"] },
  "Veg Thali": { meals: ["lunch"] },
  "Dal Makhani": { meals: ["lunch", "dinner"], good: ["cold", "rainy"] },
  "Paneer Butter Masala": { meals: ["lunch", "dinner"], good: ["cold"] },
  "Kadai Paneer": { meals: ["lunch", "dinner"] },
  "Chole Bhature": { meals: ["lunch"], good: ["cold"] },
  "Butter Chicken": { meals: ["lunch", "dinner"], good: ["cold"] },
  "Chettinad Chicken": { meals: ["lunch", "dinner"], good: ["rainy", "cold"] },
  "Rogan Josh": { meals: ["dinner"], good: ["cold"] },
  "Prawn Curry": { meals: ["lunch", "dinner"] },
  "Crab Masala": { meals: ["dinner"] },
  "Fish Fry": { meals: ["lunch", "dinner"], good: ["rainy"] },
  "Hyderabadi Chicken Biryani": { meals: ["lunch", "dinner", "late_night"] },
  "Mutton Biryani": { meals: ["lunch", "dinner", "late_night"], good: ["cold"] },
  "Veg Dum Biryani": { meals: ["lunch", "dinner", "late_night"] },
  "Paneer Biryani": { meals: ["lunch", "dinner", "late_night"] },
  "Egg Biryani": { meals: ["lunch", "dinner", "late_night"] },
  "Egg Fried Rice": { meals: ["dinner", "late_night"] },
  "Schezwan Fried Rice": { meals: ["dinner", "late_night"] },
  "Veg Hakka Noodles": { meals: ["snacks", "dinner", "late_night"] },
  "Veg Manchurian": { meals: ["snacks", "dinner"], good: ["rainy"] },
  "Chilli Paneer": { meals: ["snacks", "dinner"], good: ["rainy"] },
  "Kung Pao Chicken": { meals: ["dinner"] },
  "Chicken Kathi Roll": { meals: ["snacks", "late_night"], good: ["rainy"] },
  "Grilled Chicken Bowl": { meals: ["lunch"], good: ["hot"] },
  "Quinoa Salad": { meals: ["lunch"], good: ["hot"] },
  "Paneer Tikka Salad": { meals: ["lunch", "dinner"], good: ["hot"] },
  "Pani Puri": { meals: ["snacks"], good: ["hot"] },
  "Bhel Puri": { meals: ["snacks"], good: ["hot"] },
  "Vada Pav": { meals: ["breakfast", "snacks"], good: ["rainy"] },
  "Pav Bhaji": { meals: ["snacks", "dinner"], good: ["rainy", "cold"] },
  Dabeli: { meals: ["snacks"] },
  "Peanut Chikki": { meals: ["snacks"], good: ["cold"] },
  "Gulab Jamun": { meals: ["dessert"], good: ["cold"] },
  Rasmalai: { meals: ["dessert"], good: ["hot"] },
  "Chocolate Brownie": { meals: ["dessert"], good: ["rainy", "cold"] },
  "Fruit Custard": { meals: ["dessert"], good: ["hot"] },
};

/** "Masala Dosa (Ghee Roast)" -> "Masala Dosa". */
export const baseName = (name: string) => name.replace(/\s*\(.*\)$/, "");

function istHour(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(now)) % 24;
}

export function mealAt(now: Date): Meal {
  const h = istHour(now);
  if (h >= 5 && h < 11) return "breakfast";
  if (h >= 11 && h < 16) return "lunch";
  if (h >= 16 && h < 19) return "snacks";
  if (h >= 19 && h < 23) return "dinner";
  return "late_night";
}

function partOfDay(now: Date): string {
  const h = istHour(now);
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 16) return "afternoon";
  if (h >= 16 && h < 20) return "evening";
  return "night";
}

const MEAL_WHY: Record<Tag, string> = {
  breakfast: "A breakfast favourite",
  lunch: "A good lunch",
  snacks: "An evening snack",
  dinner: "A dinner favourite",
  late_night: "A late-night favourite",
  dessert: "Something sweet to finish",
};
const WEATHER_WHY: Record<Exclude<WeatherKind, "pleasant">, string> = {
  rainy: "Hot and comforting for a rainy",
  hot: "Light and cool for a hot",
  cold: "Warming for a cool",
};

export function suggestDishes(catalog: Catalog, user: DinerProfile, now: Date, weather: Weather | null, limit = 4) {
  const meal = mealAt(now);
  const mood = weather && weather.kind !== "pleasant" ? weather.kind : null;
  const wantsDessert = meal === "dinner" || meal === "lunch" || meal === "late_night";
  type Candidate = { dish: Dish; restaurantId: string; score: number; tag: Tag; weatherMatch: boolean };
  const candidates: Candidate[] = [];

  for (const r of catalog.restaurants) {
    if (r.city !== user.city) continue;
    const a = availability(r, now);
    // Open now, or opening within two hours (breakfast at 8:30 when kitchens open at 10).
    if (a.state === "closed_today" || (a.state === "opens_later" && a.opensInMinutes > 120)) continue;
    const later = a.state === "opens_later";
    for (const d of catalog.dishesByRestaurant.get(r.id) ?? []) {
      const tags = TAGS[baseName(d.name)];
      if (!tags) continue;
      const tag: Tag | null = tags.meals.includes(meal) ? meal : wantsDessert && tags.meals.includes("dessert") ? "dessert" : null;
      if (!tag) continue;
      if (d.price > user.budget) continue;
      if (!checkDishForUser(d, user).safe) continue;
      const weatherMatch = !!mood && !!tags.good?.includes(mood);
      // Weather first, then how well the dish and the restaurant are rated.
      const score = (weatherMatch ? 2 : 0) + d.rating + r.rating / 2 - (tag === "dessert" ? 1 : 0) - (later ? 1.5 : 0);
      candidates.push({ dish: d, restaurantId: r.id, score, tag, weatherMatch });
    }
  }

  candidates.sort((x, y) => y.score - x.score || x.dish.price - y.dish.price);
  // One of each dish, at most one dessert, and no more than two from one restaurant.
  const picked: Candidate[] = [];
  const perRestaurant = new Map<string, number>();
  for (const c of candidates) {
    if (picked.length >= limit) break;
    if (picked.some((p) => baseName(p.dish.name) === baseName(c.dish.name))) continue;
    if (c.tag === "dessert" && picked.some((p) => p.tag === "dessert")) continue;
    if ((perRestaurant.get(c.restaurantId) ?? 0) >= 2) continue;
    picked.push(c);
    perRestaurant.set(c.restaurantId, (perRestaurant.get(c.restaurantId) ?? 0) + 1);
  }

  return {
    meal,
    suggestions: picked.map((c) => {
      const r = catalog.restaurantById.get(c.restaurantId)!;
      const a = availability(r, now);
      const why = c.weatherMatch && mood !== null ? `${WEATHER_WHY[mood]} ${partOfDay(now)}` : MEAL_WHY[c.tag];
      return {
        dish: dishView(c.dish, r, user, a),
        restaurant: { id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, availability: describeAvailability(a).note },
        why,
      };
    }),
  };
}
