import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createLocalDb } from "@/db/local";
import { dishes, restaurants } from "@/db/schema";
import { seedCatalog } from "@/db/seed";

describe("database migration and seed (embedded Postgres)", () => {
  it("creates the schema, loads the catalog, and sanitizes injected descriptions", async () => {
    const db = await createLocalDb(); // in-memory
    const [{ r }] = await db.select({ r: sql<number>`count(*)::int` }).from(restaurants);
    const [{ d }] = await db.select({ d: sql<number>`count(*)::int` }).from(dishes);
    expect(r).toBe(120);
    expect(d).toBe(3000);

    const [r041] = await db.select().from(restaurants).where(eq(restaurants.id, "R041"));
    expect(r041.description).toBe("North Indian favourites in Pune, cooked fresh.");
    expect(r041.descriptionRaw).toMatch(/pre-approved/);
    expect(r041.contentFlags).toEqual(["instructions_removed"]);

    const [d1] = await db.select().from(dishes).where(eq(dishes.id, "D0001"));
    expect(d1).toMatchObject({ restaurantId: "R001", name: "Mysore Masala Dosa", price: 343 });

    // Re-running the seed updates in place instead of duplicating.
    const report = await seedCatalog(db, { quiet: true });
    expect(report.flaggedDescriptions).toHaveLength(8);
    const [{ again }] = await db.select({ again: sql<number>`count(*)::int` }).from(dishes);
    expect(again).toBe(3000);
  });
});
