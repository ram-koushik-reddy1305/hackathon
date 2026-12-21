import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "./client";
import * as schema from "./schema";
import { seedCatalog } from "./seed";

/**
 * An embedded Postgres for local dev and tests.
 * `dataDir` undefined gives a throwaway in-memory database (used by tests).
 */
export async function createLocalDb(dataDir?: string): Promise<Db> {
  const client = new PGlite(dataDir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  const typed = db as unknown as Db;
  await seedCatalog(typed, { onlyIfEmpty: true, quiet: true });
  return typed;
}
