import { getDb, type Db } from "@/db/client";
import type { Catalog } from "@/domain/search";
import { getCatalog } from "./catalog";
import { requireProfile, type StoredProfile } from "./profiles";

/** Everything a commerce operation needs. Tests build one with a fixed clock. */
export interface Ctx {
  db: Db;
  catalog: Catalog;
  userId: string;
  profile: StoredProfile;
  now: Date;
  /** Order simulator speed-up (SIM_SPEED). */
  simSpeed: number;
}

export function simSpeedFromEnv(): number {
  const n = Number(process.env.SIM_SPEED ?? 10);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

export async function createContext(userId: string, opts: { db?: Db; now?: Date } = {}): Promise<Ctx> {
  const db = opts.db ?? (await getDb());
  const [catalog, profile] = await Promise.all([getCatalog(db), requireProfile(db, userId)]);
  return { db, catalog, userId, profile, now: opts.now ?? new Date(), simSpeed: simSpeedFromEnv() };
}
