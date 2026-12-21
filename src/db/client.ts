import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/** The query-builder interface shared by both drivers below. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

let dbPromise: Promise<Db> | null = null;

/**
 * Production: Neon serverless Postgres over HTTP (needs DATABASE_URL).
 * Local dev and tests: PGlite, real Postgres compiled to WebAssembly running
 * in-process, so `npm run dev` works with zero accounts or setup.
 *
 * No code path needs a multi-statement transaction (see place_order), which is
 * why the simple HTTP driver is enough in production.
 */
export function getDb(): Promise<Db> {
  dbPromise ??= createDb();
  return dbPromise;
}

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) return drizzleNeon(neon(url), { schema }) as unknown as Db;
  const { createLocalDb } = await import("./local");
  return createLocalDb(process.env.PGLITE_DIR ?? ".pglite");
}

/** For tests: swap in a specific database instance. */
export function setDbForTests(db: Db | null) {
  dbPromise = db ? Promise.resolve(db) : null;
}
