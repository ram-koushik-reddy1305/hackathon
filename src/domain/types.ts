/**
 * Shared domain types. Everything in src/domain is plain TypeScript with no
 * framework or database imports, so every rule can be unit-tested directly and
 * reused by the REST API, the MCP server and the Genie agent.
 */

export const DIETS = ["veg", "eggetarian", "jain", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

/** The allergen vocabulary used by the dataset. */
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  /** Sanitized description. The raw text never leaves the database. */
  description: string;
  /** Set when the raw description contained instruction-like text that we removed. */
  contentFlags: string[];
  lat: number;
  lng: number;
  rating: number;
  /** "HH:MM-HH:MM" in IST. May cross midnight, e.g. "18:00-02:00". */
  openHours: string;
  /** Platform switch. false means closed today: no orders at all. */
  isOpen: boolean;
  priceBand: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  /** 0 to 5 in the data (the README says 1 to 5, but 430 dishes have 0). */
  spiceLevel: number;
  allergens: Allergen[];
  /** Rupees, taxes included. */
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface Address extends LatLng {
  label: string;
}

/** What the rules need to know about the person ordering. */
export interface DinerProfile {
  diet: Diet;
  allergens: Allergen[];
  /** Free-text things to avoid that are not in the allergen vocabulary, e.g. "fish". */
  avoidTerms: string[];
  /** Default per-order budget in rupees. Exceeding it needs explicit acknowledgement. */
  budget: number;
  city: City;
  address: Address;
}
