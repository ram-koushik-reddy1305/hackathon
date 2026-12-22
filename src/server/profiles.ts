import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { profiles } from "@/db/schema";
import { normalizeAllergies } from "@/domain/allergens";
import { TwiggyError } from "@/domain/errors";
import { CITY_CENTRES } from "@/domain/geo";
import { findLocality, normalizeCity } from "@/domain/places";
import { DIETS, type Allergen, type City, type DinerProfile } from "@/domain/types";

export interface StoredProfile extends DinerProfile {
  userId: string;
  displayName: string;
  addressLine: string;
}

export async function getProfile(db: Db, userId: string): Promise<StoredProfile | null> {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (!row) return null;
  return {
    userId: row.userId,
    displayName: row.displayName,
    city: row.city as City,
    address: { label: row.addressLabel, lat: row.lat, lng: row.lng },
    addressLine: row.addressLine,
    diet: row.diet,
    allergens: row.allergens as Allergen[],
    avoidTerms: row.avoidTerms,
    budget: row.budget,
  };
}

export async function requireProfile(db: Db, userId: string): Promise<StoredProfile> {
  const p = await getProfile(db, userId);
  if (!p) throw new TwiggyError("PROFILE_REQUIRED", "This user has no profile yet.");
  return p;
}

export const ProfileInput = z.object({
  displayName: z.string().trim().min(1).max(60),
  city: z.string().transform((c, ctx) => {
    const city = normalizeCity(c);
    if (!city) ctx.addIssue({ code: "custom", message: "Twiggy delivers in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune." });
    return city as City;
  }),
  /** One of the preset areas for the city (see LOCALITIES); defaults to the city centre. */
  locality: z.string().trim().max(60).optional(),
  addressLine: z.string().trim().max(200).default(""),
  diet: z.enum(DIETS),
  allergens: z.array(z.string().trim().max(40)).max(20).default([]),
  budget: z.number().int().min(50).max(50_000).default(500),
});
export type ProfileInput = z.input<typeof ProfileInput>;

export async function saveProfile(db: Db, userId: string, input: ProfileInput): Promise<StoredProfile> {
  const p = ProfileInput.parse(input);
  const place = (p.locality && findLocality(p.city, p.locality)) || CITY_CENTRES[p.city];
  const { allergens, avoidTerms } = normalizeAllergies(p.allergens);
  const values = {
    userId,
    displayName: p.displayName,
    city: p.city,
    addressLabel: place.label,
    addressLine: p.addressLine,
    lat: place.lat,
    lng: place.lng,
    diet: p.diet,
    allergens,
    avoidTerms,
    budget: p.budget,
    updatedAt: new Date(),
  };
  await db.insert(profiles).values(values).onConflictDoUpdate({ target: profiles.userId, set: values });
  return (await getProfile(db, userId))!;
}

/** The profile as shown to users and agents. */
export function profileView(p: StoredProfile) {
  return {
    name: p.displayName,
    city: p.city,
    deliver_to: { area: p.address.label, line: p.addressLine },
    diet: p.diet,
    allergens: p.allergens,
    ...(p.avoidTerms.length ? { also_avoids: p.avoidTerms } : {}),
    budget_per_order: p.budget,
  };
}
