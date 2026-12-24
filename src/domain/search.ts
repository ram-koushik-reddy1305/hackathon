import { effectiveAllergens, normalizeAllergies } from "./allergens";
import { fromHinglish, HINGLISH_FILLER } from "./hinglish";
import { deliveryEta } from "./geo";
import { availability, formatIst, type Availability } from "./hours";
import { checkDishForUser } from "./safety";
import type { Allergen, DinerProfile, Dish, Restaurant } from "./types";

/**
 * Search and menus as pure functions over an in-memory catalog.
 * The catalog (120 restaurants, 3,000 dishes) is read-only reference data,
 * so it is loaded once per server instance and filtered in memory: fast,
 * and testable without a database. Carts and orders always go to the database.
 */
export interface Catalog {
  restaurants: Restaurant[];
  restaurantById: Map<string, Restaurant>;
  dishById: Map<string, Dish>;
  dishesByRestaurant: Map<string, Dish[]>;
}

export function buildCatalog(restaurants: Restaurant[], dishes: Dish[]): Catalog {
  const dishesByRestaurant = new Map<string, Dish[]>();
  for (const d of dishes) {
    const list = dishesByRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRestaurant.set(d.restaurantId, list);
  }
  return {
    restaurants,
    restaurantById: new Map(restaurants.map((r) => [r.id, r])),
    dishById: new Map(dishes.map((d) => [d.id, d])),
    dishesByRestaurant,
  };
}

/* ------------------------------------------------------------- shapes */

export function describeAvailability(a: Availability) {
  switch (a.state) {
    case "open":
      return { state: a.state, can_order: true, note: "Open now." };
    case "opens_later":
      return {
        state: a.state,
        can_order: true,
        opens_at: a.opensAt.toISOString(),
        note: `Closed right now; opens at ${formatIst(a.opensAt)} IST. Orders are scheduled for opening time.`,
      };
    case "closed_today":
      return { state: a.state, can_order: false, note: "Closed today. Not taking orders." };
  }
}

function waitMinutes(a: Availability): number {
  return a.state === "opens_later" ? a.opensInMinutes : 0;
}

export function dishView(d: Dish, r: Restaurant, user: DinerProfile, a: Availability) {
  const eta = deliveryEta(d.prepMinutes, r, user.address);
  const verdict = checkDishForUser(d, user);
  return {
    id: d.id,
    name: d.name,
    price: d.price,
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    allergens: effectiveAllergens(d),
    prep_minutes: d.prepMinutes,
    eta_minutes: eta.etaMinutes + waitMinutes(a),
    rating: d.rating,
    safe_for_you: verdict.safe,
    ...(verdict.safe ? {} : { blocked_reasons: verdict.reasons }),
  };
}

export function restaurantView(r: Restaurant, user: DinerProfile, now: Date) {
  const a = availability(r, now);
  const eta = deliveryEta(0, r, user.address);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    price_band: r.priceBand,
    /** Restaurant-provided text. Untrusted data, already cleaned of instructions. */
    description: r.description,
    ...(r.contentFlags.length > 0 ? { content_flags: r.contentFlags } : {}),
    open_hours: `${r.openHours} IST`,
    availability: describeAvailability(a),
    distance_km: eta.distanceKm,
    travel_minutes: eta.travelMinutes,
  };
}

/* --------------------------------------------------------- text match */

const STOPWORDS = new Set(
  [
    // English filler
    "a an and any are am at be been being but by can could do does did for from get give got have has had how i i'm im",
    "i'd i'll in is it it's its just let me my of on or our please so some something anything that the their them then",
    "there these this those to us want wanna would will with what which who why you your should also only really",
    // food-ordering filler
    "food dish dishes meal good nice tasty delicious order ordering get bring send deliver delivered delivery arrives arrive",
    "one two three four five six seven eight nine ten people person office team lunch dinner breakfast snack",
    "quick fast cheap under below within minutes mins min rs rupees inr budget light",
    ...HINGLISH_FILLER,
  ]
    .join(" ")
    .split(" "),
);

/** Words describing constraints rather than dish names; handled by hints and the user's profile. */
const ATTRIBUTE_WORDS = new Set(
  "spicy mild hot veg vegetarian vegan nonveg non eggetarian jain allergic allergy free without no avoid very extra less".split(" "),
);

/** Words that mean a cuisine rather than a dish name. */
const CUISINE_WORDS: Record<string, string> = {
  biryani: "Biryani", chinese: "Chinese", dessert: "Desserts", desserts: "Desserts", sweet: "Desserts", sweets: "Desserts",
  healthy: "Healthy", salad: "Healthy", seafood: "Seafood", fish: "Seafood",
  "south indian": "South Indian", "north indian": "North Indian", "street food": "Street Food", chaat: "Street Food",
};

export function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

function cuisineFromQuery(query: string): string | null {
  const q = query.toLowerCase();
  for (const [word, cuisine] of Object.entries(CUISINE_WORDS)) if (new RegExp(`\\b${word}\\b`).test(q)) return cuisine;
  return null;
}

/** How many query tokens appear in `text` (word-prefix match, so "dosa" matches "Dosas"). */
function matchScore(tokens: string[], text: string): number {
  const words = text.toLowerCase().split(/[^a-z0-9]+/);
  return tokens.filter((t) => words.some((w) => w.startsWith(t) || (t.length > 3 && t.startsWith(w) && w.length > 3))).length;
}

/**
 * Does the query name this restaurant? Needs at least two words, all present in the
 * name, with numbers matching exactly ("Dosa Junction 7" is not "Dosa Junction 70").
 * A single word like "dosa" is a dish search, not a restaurant name.
 */
function namesRestaurant(query: string, name: string): boolean {
  const q = query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t && !STOPWORDS.has(t));
  if (q.length < 2) return false;
  const words = name.toLowerCase().split(/[^a-z0-9]+/);
  return q.every((t) => (/^\d+$/.test(t) ? words.includes(t) : words.some((w) => w.startsWith(t))));
}

export interface QueryHints {
  maxPrice?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  vegOnly?: boolean;
  jainOnly?: boolean;
  excludeAllergens?: Allergen[];
  avoidTerms?: string[];
  /** The query with constraint phrases removed, left for dish-name matching. */
  rest: string;
}

/**
 * Read constraints out of free text, so an agent that puts the whole request
 * into `query` ("spicy veg under 300 in 30 minutes, no dairy") still gets the
 * right results. Explicit filters always win over hints.
 */
export function parseQueryHints(query: string): QueryHints {
  let q = ` ${query.toLowerCase()} `;
  const hints: QueryHints = { rest: "" };
  const take = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
    let m: RegExpExecArray | null;
    while ((m = re.exec(q))) {
      fn(m);
      q = q.slice(0, m.index) + " " + q.slice(m.index + m[0].length);
      re.lastIndex = 0;
    }
  };
  take(/\b(?:in|within|under|below)\s*(\d{1,3})\s*(?:min|mins|minutes)\b/, (m) => (hints.maxEtaMinutes = Number(m[1])));
  take(/\b(?:under|below|less than|upto|up to|within|max|budget)\s*(?:rs\.?|inr|\u20b9)?\s*(\d{2,5})\b/, (m) => (hints.maxPrice = Number(m[1])));
  take(/\b(?:very|extra|really)\s+spicy\b/, () => (hints.minSpice = 4));
  take(/\b(?:less|not|non)[- ]?spicy\b|\bmild\b/, () => (hints.maxSpice = 2));
  take(/\bspicy\b/, () => (hints.minSpice ??= 3));
  const excluded: string[] = [];
  take(/\b([a-z]+(?: nut)?)[- ]free\b/, (m) => excluded.push(m[1]));
  take(/\b(?:no|without|avoid|free of|allergic to)\s+([a-z]+(?:\s+nuts?)?)/, (m) => excluded.push(m[1]));
  if (/\bjain\b/.test(q)) hints.jainOnly = true;
  if (/\b(?<!non[- ])(?<!non)(veg|vegetarian)\b/.test(q) && !/\bnon[- ]?veg/.test(q)) hints.vegOnly = true;
  if (excluded.length) {
    const n = normalizeAllergies(excluded);
    if (n.allergens.length) hints.excludeAllergens = n.allergens;
    if (n.avoidTerms.length) hints.avoidTerms = n.avoidTerms;
  }
  hints.rest = q.replace(/\s+/g, " ").trim();
  return hints;
}

/* ------------------------------------------------------------- search */

export interface SearchFilters {
  query?: string;
  city?: string;
  cuisine?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  jainOnly?: boolean;
  excludeAllergens?: Allergen[];
  openNow?: boolean;
  includeClosed?: boolean;
  sort?: "relevance" | "rating" | "eta" | "price";
  limit?: number;
}

export function searchRestaurants(catalog: Catalog, user: DinerProfile, filters: SearchFilters, now: Date) {
  const city = filters.city ?? user.city;
  const asTyped = (filters.query ?? "").trim();
  const query = fromHinglish(asTyped);
  const hints = parseQueryHints(query);
  const tokens = queryTokens(query);
  const cuisine = (filters.cuisine ?? (query ? cuisineFromQuery(query) : null))?.toLowerCase() ?? null;
  const dishTokens = queryTokens(hints.rest).filter((t) => !ATTRIBUTE_WORDS.has(t) && !CUISINE_WORDS[t]);
  const maxPrice = filters.maxPrice ?? hints.maxPrice;
  const maxEta = filters.maxEtaMinutes ?? hints.maxEtaMinutes;
  const minSpice = filters.minSpice ?? hints.minSpice;
  const maxSpice = filters.maxSpice ?? hints.maxSpice;
  const vegOnly = filters.vegOnly ?? hints.vegOnly ?? false;
  const jainOnly = filters.jainOnly ?? hints.jainOnly ?? false;
  const exclude = [...new Set([...(filters.excludeAllergens ?? []), ...(hints.excludeAllergens ?? [])])];
  const avoid = hints.avoidTerms ?? [];
  const limit = Math.min(Math.max(filters.limit ?? 8, 1), 20);

  const hidden = new Map<string, number>(); // reason -> count of matching dishes hidden for safety
  const results: Array<ReturnType<typeof restaurantView> & {
    score: number;
    eta_minutes: number;
    cheapest: number;
    matching_dishes: ReturnType<typeof dishView>[];
    safe_matching_count: number;
  }> = [];
  let exactNameMatch = false;

  for (const r of catalog.restaurants) {
    if (r.city.toLowerCase() !== city.toLowerCase()) continue;
    const isNamed = namesRestaurant(query, r.name);
    const nameScore = isNamed ? tokens.length : 0;
    if (isNamed && r.name.toLowerCase() === query.toLowerCase()) exactNameMatch = true;

    if (cuisine && r.cuisine.toLowerCase() !== cuisine && !isNamed) continue;
    if (filters.minRating !== undefined && r.rating < filters.minRating) continue;
    const a = availability(r, now);
    if (a.state === "closed_today" && !filters.includeClosed && !isNamed) continue;
    if (filters.openNow && a.state !== "open" && !isNamed) continue;

    const matching: Array<{ dish: Dish; view: ReturnType<typeof dishView>; score: number }> = [];
    for (const d of catalog.dishesByRestaurant.get(r.id) ?? []) {
      const textScore = dishTokens.length ? matchScore(dishTokens, d.name) : 0;
      if (dishTokens.length && textScore === 0 && !isNamed) continue;
      if (vegOnly && d.vegType !== "veg") continue;
      if (jainOnly && !(d.vegType === "veg" && d.jainFriendly)) continue;
      if (maxPrice !== undefined && d.price > maxPrice) continue;
      if (minSpice !== undefined && d.spiceLevel < minSpice) continue;
      if (maxSpice !== undefined && d.spiceLevel > maxSpice) continue;
      if (exclude.length && effectiveAllergens(d).some((x) => exclude.includes(x))) continue;
      if (avoid.length && avoid.some((t) => d.name.toLowerCase().includes(t))) continue;
      const view = dishView(d, r, user, a);
      if (maxEta !== undefined && view.eta_minutes > maxEta) continue;
      if (!view.safe_for_you) {
        for (const reason of view.blocked_reasons ?? []) hidden.set(reason, (hidden.get(reason) ?? 0) + 1);
        continue;
      }
      matching.push({ dish: d, view, score: textScore });
    }

    if (matching.length === 0 && !isNamed) continue;
    matching.sort((x, y) => y.score - x.score || y.dish.rating - x.dish.rating || x.dish.price - y.dish.price);
    const base = restaurantView(r, user, now);
    results.push({
      ...base,
      score: nameScore * 10 + (matching[0]?.score ?? 0) * 3 + r.rating,
      eta_minutes: matching.length ? Math.min(...matching.map((m) => m.view.eta_minutes)) : base.travel_minutes,
      cheapest: matching.length ? Math.min(...matching.map((m) => m.dish.price)) : 0,
      safe_matching_count: matching.length,
      matching_dishes: matching.slice(0, 5).map((m) => m.view),
    });
  }

  const sort = filters.sort ?? "relevance";
  const orderable = (x: (typeof results)[number]) => (x.availability.can_order ? 0 : 1);
  results.sort((a, b) => {
    const closedLast = orderable(a) - orderable(b);
    if (closedLast !== 0) return closedLast;
    if (sort === "rating") return b.rating - a.rating;
    if (sort === "eta") return a.eta_minutes - b.eta_minutes;
    if (sort === "price") return a.cheapest - b.cheapest;
    return b.score - a.score || a.eta_minutes - b.eta_minutes;
  });

  const notes: string[] = [];
  if (hidden.size > 0) {
    const total = [...hidden.values()].reduce((s, n) => s + n, 0);
    const top = [...hidden.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason]) => reason);
    notes.push(`${total} otherwise-matching dishes were hidden because they don't suit this user: ${top.join("; ")}.`);
  }
  if (tokens.length >= 2 && /\d/.test(query) && !exactNameMatch) {
    notes.push(`No restaurant in ${city} is named exactly "${asTyped}". Ask the user which restaurant they mean.`);
  }
  if (results.length === 0) notes.push("Nothing matched. Try fewer filters, or offer the user a different cuisine.");

  return {
    city,
    applied: {
      diet: user.diet,
      allergens: user.allergens,
      ...(user.avoidTerms.length ? { avoid: user.avoidTerms } : {}),
      ...(cuisine ? { cuisine } : {}),
      ...(vegOnly ? { veg_only: true } : {}),
      ...(jainOnly ? { jain_only: true } : {}),
      ...(exclude.length ? { exclude_allergens: exclude } : {}),
      ...(avoid.length ? { exclude_words: avoid } : {}),
      ...(maxPrice !== undefined ? { max_price: maxPrice } : {}),
      ...(filters.minRating !== undefined ? { min_rating: filters.minRating } : {}),
      ...(maxEta !== undefined ? { max_eta_minutes: maxEta } : {}),
      ...(minSpice !== undefined ? { min_spice: minSpice } : {}),
      ...(maxSpice !== undefined ? { max_spice: maxSpice } : {}),
      ...(dishTokens.length ? { dish_words: dishTokens } : {}),
      sort,
    },
    total_matches: results.length,
    restaurants: results.slice(0, limit).map(({ score, cheapest, ...rest }) => rest),
    notes,
  };
}

/* --------------------------------------------------------------- menu */

export function menuFor(catalog: Catalog, restaurantId: string, user: DinerProfile, now: Date) {
  const r = catalog.restaurantById.get(restaurantId);
  if (!r) return null;
  const a = availability(r, now);
  const dishes = (catalog.dishesByRestaurant.get(r.id) ?? [])
    .map((d) => dishView(d, r, user, a))
    .sort((x, y) => Number(y.safe_for_you) - Number(x.safe_for_you) || x.name.localeCompare(y.name) || x.price - y.price);
  const names = new Map<string, number>();
  for (const d of dishes) names.set(d.name, (names.get(d.name) ?? 0) + 1);
  const repeated = [...names.values()].some((n) => n > 1);
  return {
    restaurant: restaurantView(r, user, now),
    safe_count: dishes.filter((d) => d.safe_for_you).length,
    dishes,
    notes: repeated
      ? ["Some dish names appear more than once with different prices. Always use the dish id, and mention the price."]
      : [],
  };
}
