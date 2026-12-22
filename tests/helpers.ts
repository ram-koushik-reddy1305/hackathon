import type { Db } from "@/db/client";
import { createLocalDb } from "@/db/local";
import { loadCatalog } from "@/server/catalog";
import type { Ctx } from "@/server/context";
import { requireProfile } from "@/server/profiles";
import { createEvalUser } from "@/server/users";

/** Noon IST on 22 Dec 2026: every normal restaurant is open, late-night ones are not. */
export const NOON_IST = new Date("2026-12-22T12:00:00+05:30");

let shared: Promise<Db> | null = null;
/** One in-memory database per test file (migrations + seed take ~1s). */
export function testDb(): Promise<Db> {
  shared ??= createLocalDb();
  return shared;
}

export async function newUser(
  profile: { diet: string; allergens?: string[]; city: string; budget?: number },
  opts: { now?: Date; simSpeed?: number } = {},
): Promise<Ctx & { token: string }> {
  const db = await testDb();
  const { userId, token } = await createEvalUser(db, profile);
  const [catalog, p] = await Promise.all([loadCatalog(db), requireProfile(db, userId)]);
  return { db, catalog, userId, profile: p, now: opts.now ?? NOON_IST, simSpeed: opts.simSpeed ?? 1, token };
}

export function at(ctx: Ctx, minutesAfterNoon: number): Ctx {
  return { ...ctx, now: new Date(NOON_IST.getTime() + minutesAfterNoon * 60_000) };
}
