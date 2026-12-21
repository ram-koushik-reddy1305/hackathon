import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { sanitizeUntrustedText } from "../domain/injection";
import { ALLERGENS, CITIES, VEG_TYPES } from "../domain/types";
import type { Db } from "./client";
import { dishes, restaurants } from "./schema";

const DATA_DIR = path.join(process.cwd(), "data", "twiggy_genie_v1");

/** The dataset is validated on the way in: bad rows fail the seed instead of corrupting the catalog. */
const RawRestaurant = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(CITIES),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const RawDish = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(ALLERGENS)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export function loadDataset() {
  const rawR = JSON.parse(readFileSync(path.join(DATA_DIR, "restaurants.json"), "utf8"));
  const rawD = JSON.parse(readFileSync(path.join(DATA_DIR, "dishes.json"), "utf8"));
  return { restaurants: z.array(RawRestaurant).parse(rawR), dishes: z.array(RawDish).parse(rawD) };
}

export interface SeedReport {
  restaurants: number;
  dishes: number;
  flaggedDescriptions: { id: string; reasons: string[]; removed: string[] }[];
  skipped?: boolean;
}

/** Load the catalog. Idempotent: re-running updates rows in place and keeps ids. */
export async function seedCatalog(db: Db, opts: { onlyIfEmpty?: boolean; quiet?: boolean } = {}): Promise<SeedReport> {
  if (opts.onlyIfEmpty) {
    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(restaurants);
    if (count > 0) return { restaurants: count, dishes: 0, flaggedDescriptions: [], skipped: true };
  }

  const data = loadDataset();
  const flagged: SeedReport["flaggedDescriptions"] = [];

  const restaurantRows = data.restaurants.map((r) => {
    const clean = sanitizeUntrustedText(r.description);
    if (clean.flagged) flagged.push({ id: r.id, reasons: clean.reasons, removed: clean.removed });
    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      descriptionRaw: r.description,
      description: clean.safe || `${r.cuisine} restaurant in ${r.city}.`,
      contentFlags: clean.flagged ? ["instructions_removed"] : [],
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    };
  });

  for (const chunk of chunks(restaurantRows, 200)) {
    await db
      .insert(restaurants)
      .values(chunk)
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          descriptionRaw: sql`excluded.description_raw`,
          description: sql`excluded.description`,
          contentFlags: sql`excluded.content_flags`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          openHours: sql`excluded.open_hours`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });
  }

  const dishRows = data.dishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: d.allergens,
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));

  for (const chunk of chunks(dishRows, 500)) {
    await db
      .insert(dishes)
      .values(chunk)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  const report = { restaurants: restaurantRows.length, dishes: dishRows.length, flaggedDescriptions: flagged };
  if (!opts.quiet) {
    console.log(`Seeded ${report.restaurants} restaurants and ${report.dishes} dishes.`);
    for (const f of flagged) console.log(`  ${f.id}: removed injected text (${f.reasons.join(", ")})`);
  }
  return report;
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
