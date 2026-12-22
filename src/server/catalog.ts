import type { Db } from "@/db/client";
import { dishes, restaurants } from "@/db/schema";
import { buildCatalog, type Catalog } from "@/domain/search";
import type { Allergen, City, Dish, Restaurant, VegType } from "@/domain/types";

const TTL_MS = 5 * 60_000;
let cache: { catalog: Catalog; loadedAt: number } | null = null;

/**
 * The catalog is reference data that only changes when the dataset is re-seeded,
 * so each server instance loads it once and keeps it for a few minutes.
 */
export async function getCatalog(db: Db): Promise<Catalog> {
  if (cache && Date.now() - cache.loadedAt < TTL_MS) return cache.catalog;
  const catalog = await loadCatalog(db);
  cache = { catalog, loadedAt: Date.now() };
  return catalog;
}

export function clearCatalogCache() {
  cache = null;
}

export async function loadCatalog(db: Db): Promise<Catalog> {
  const [rRows, dRows] = await Promise.all([db.select().from(restaurants), db.select().from(dishes)]);
  const rs: Restaurant[] = rRows.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city as City,
    cuisine: r.cuisine,
    description: r.description, // the sanitized text; description_raw is never read here
    contentFlags: r.contentFlags,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.openHours,
    isOpen: r.isOpen,
    priceBand: r.priceBand,
  }));
  const ds: Dish[] = dRows.map((d) => ({
    id: d.id,
    restaurantId: d.restaurantId,
    name: d.name,
    vegType: d.vegType as VegType,
    jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel,
    allergens: d.allergens as Allergen[],
    price: d.price,
    prepMinutes: d.prepMinutes,
    rating: d.rating,
  }));
  rs.sort((a, b) => a.id.localeCompare(b.id));
  ds.sort((a, b) => a.id.localeCompare(b.id));
  return buildCatalog(rs, ds);
}
