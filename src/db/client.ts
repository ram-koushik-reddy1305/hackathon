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

const shared = globalThis as { __twiggyLocalDb?: Promise<Db> };

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) return drizzleNeon(neon(url), { schema }) as unknown as Db;
  // One embedded database per process. Next.js loads route handlers and pages as
  // separate bundles, each with its own copy of this module, and two PGlite
  // instances on the same folder don't see each other's writes (a session created
  // by /api/auth would be invisible to the pages).
  shared.__twiggyLocalDb ??= import("./local").then(({ createLocalDb }) => createLocalDb(process.env.PGLITE_DIR ?? ".pglite"));
  return shared.__twiggyLocalDb;
}

/** For tests: swap in a specific database instance. */
export function setDbForTests(db: Db | null) {
  dbPromise = db ? Promise.resolve(db) : null;
}
