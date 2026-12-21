import { ALLERGENS, type Allergen, type Dish } from "./types";

/**
 * Words people actually type, mapped to the dataset's allergen vocabulary.
 * "nuts" is ambiguous, so it maps to both peanut and tree_nut (safer).
 */
const SYNONYMS: Record<string, Allergen[]> = {
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"],
  ghee: ["dairy"], butter: ["dairy"], curd: ["dairy"], yogurt: ["dairy"], yoghurt: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], soybeans: ["soy"],
  peanut: ["peanut"], peanuts: ["peanut"], groundnut: ["peanut"], groundnuts: ["peanut"], moongphali: ["peanut"],
  tree_nut: ["tree_nut"], tree_nuts: ["tree_nut"], cashew: ["tree_nut"], cashews: ["tree_nut"],
  almond: ["tree_nut"], almonds: ["tree_nut"], pistachio: ["tree_nut"], walnut: ["tree_nut"],
  kaju: ["tree_nut"], badam: ["tree_nut"], pista: ["tree_nut"],
  nut: ["peanut", "tree_nut"], nuts: ["peanut", "tree_nut"],
  egg: ["egg"], eggs: ["egg"], anda: ["egg"],
  shellfish: ["shellfish"], prawn: ["shellfish"], prawns: ["shellfish"], shrimp: ["shellfish"],
  crab: ["shellfish"], lobster: ["shellfish"], jhinga: ["shellfish"],
};

export interface NormalizedAllergies {
  /** Allergens from the dataset vocabulary. */
  allergens: Allergen[];
  /** Anything else the user wants to avoid (e.g. "fish"), matched against dish names. */
  avoidTerms: string[];
}

/** Turn free-form input like ["Peanuts", "tree nut", "fish"] into canonical allergens plus avoid-terms. */
export function normalizeAllergies(input: readonly string[]): NormalizedAllergies {
  const allergens = new Set<Allergen>();
  const avoidTerms = new Set<string>();
  for (const raw of input) {
    const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!key) continue;
    const mapped = SYNONYMS[key];
    if (mapped) mapped.forEach((a) => allergens.add(a));
    else avoidTerms.add(key.replace(/_/g, " "));
  }
  return { allergens: [...allergens].sort(), avoidTerms: [...avoidTerms].sort() };
}

export function isAllergen(value: string): value is Allergen {
  return (ALLERGENS as readonly string[]).includes(value);
}

/**
 * Defence in depth: allergens implied by a dish's name. If a restaurant ever
 * mislabels a dish (say, "Paneer Tikka" with no dairy tag), we still catch it.
 * In this dataset the names never add anything beyond the labels; a test checks that.
 */
const NAME_HINTS: ReadonlyArray<[RegExp, Allergen]> = [
  [/\b(paneer|butter|cheese|cream|malai|rasmalai|custard|kulfi|ghee|lassi|raita|makhani)\b/i, "dairy"],
  [/\b(prawns?|shrimps?|crab|lobster|jhinga)\b/i, "shellfish"],
  [/\b(egg|eggs|omelette|anda)\b/i, "egg"],
  [/\b(peanuts?|groundnuts?|chikki)\b/i, "peanut"],
  [/\b(cashews?|kaju|almonds?|badam|pista|pistachios?|walnuts?)\b/i, "tree_nut"],
  [/\b(naan|roti|paratha|bhature|pav|noodles|pasta|bread|brownie|maida)\b/i, "gluten"],
  [/\b(soy|soya|tofu)\b/i, "soy"],
];

export function allergensImpliedByName(name: string): Allergen[] {
  return NAME_HINTS.filter(([re]) => re.test(name)).map(([, a]) => a);
}

/** Declared labels plus anything the name implies. */
export function effectiveAllergens(dish: Pick<Dish, "name" | "allergens">): Allergen[] {
  return [...new Set<Allergen>([...dish.allergens, ...allergensImpliedByName(dish.name)])].sort();
}

/** Which of the user's allergens / avoid-terms does this dish hit? Empty means safe. */
export function allergenConflicts(
  dish: Pick<Dish, "name" | "allergens">,
  user: { allergens: readonly Allergen[]; avoidTerms?: readonly string[] },
): string[] {
  const hits: string[] = effectiveAllergens(dish).filter((a) => user.allergens.includes(a));
  for (const term of user.avoidTerms ?? []) {
    const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, "i");
    if (re.test(dish.name)) hits.push(term);
  }
  return hits;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
