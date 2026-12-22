/**
 * Create tables and load the dataset.
 *   DATABASE_URL set   -> runs against that Postgres (Neon in production)
 *   DATABASE_URL unset -> runs against the local embedded database in .pglite/
 *
 * Usage: npm run db:setup
 * On Vercel this runs before every build (see "vercel-build" in package.json), so each
 * deploy brings the production database schema and catalog up to date. Both steps are
 * idempotent: applied migrations are skipped and the seed upserts rows by id.
 */
import type { Db } from "../src/db/client";
import { seedCatalog } from "../src/db/seed";
import * as schema from "../src/db/schema";
import { ensureDemoAccount } from "../src/server/users";

async function main() {
  const url = process.env.DATABASE_URL;
  if (process.env.VERCEL && !url) {
    console.log("No DATABASE_URL in this Vercel build; skipping database setup.");
    return;
  }
  let db: Db;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-http");
    const { migrate } = await import("drizzle-orm/neon-http/migrator");
    const neonDb = drizzle(neon(url), { schema });
    await migrate(neonDb, { migrationsFolder: "drizzle" });
    db = neonDb as unknown as Db;
    console.log("Migrated the Neon database.");
  } else {
    const { createLocalDb } = await import("../src/db/local");
    db = await createLocalDb(process.env.PGLITE_DIR ?? ".pglite");
    console.log("Migrated the local embedded database (.pglite).");
  }
  const report = await seedCatalog(db);
  console.log(`${report.flaggedDescriptions.length} restaurant descriptions had injected instructions removed.`);
  console.log(`Demo account ${await ensureDemoAccount(db)}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
