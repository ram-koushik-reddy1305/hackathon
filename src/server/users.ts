import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { account, cartItems, carts, preferences, user } from "@/db/schema";
import { DEMO_LOGIN } from "@/lib/demo";
import { TwiggyError } from "@/domain/errors";
import { normalizeCity } from "@/domain/places";
import { DIETS } from "@/domain/types";
import { saveProfile } from "./profiles";
import { createToken } from "./tokens";

/** Insert a bare user row (no password). Used for eval users and tests. */
export async function createUserRow(db: Db, name: string, email: string): Promise<string> {
  const id = `usr_${randomBytes(9).toString("base64url")}`;
  await db.insert(user).values({ id, name, email, emailVerified: false });
  return id;
}

/** The body of POST /api/eval/token, as defined by the contest's test contract. */
export const EvalProfileInput = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.string().trim().max(40)).max(20).default([]),
  city: z.string().trim().min(1),
  budget: z.number().int().min(1).max(100_000).default(500),
});

/**
 * Create a fresh user with the given profile and return an MCP bearer token.
 * Each call is a brand-new user, so test runs never see each other's carts or orders.
 */
export async function createEvalUser(db: Db, body: unknown) {
  const input = EvalProfileInput.parse(body);
  const city = normalizeCity(input.city);
  if (!city) {
    throw new TwiggyError("VALIDATION_ERROR", `Unknown city "${input.city}". Use Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune.`);
  }
  const suffix = randomBytes(6).toString("hex");
  const userId = await createUserRow(db, `Eval user ${suffix}`, `eval-${suffix}@eval.twiggy.local`);
  await saveProfile(db, userId, {
    displayName: "Eval user",
    city,
    diet: input.diet,
    allergens: input.allergens,
    budget: input.budget,
  });
  const { token } = await createToken(db, userId, "eval token");
  return { userId, token };
}

/**
 * The demo login from the README: Asha in Bengaluru, vegetarian, allergic to
 * peanuts, ₹600 per order. Runs on every deploy; the profile and remembered
 * notes are reset each time so every judge starts from the same place.
 */
export async function ensureDemoAccount(db: Db): Promise<"created" | "reset"> {
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, DEMO_LOGIN.email)).limit(1);
  let userId = existing?.id;
  if (!userId) {
    userId = await createUserRow(db, "Asha", DEMO_LOGIN.email);
    // The same rows Better Auth writes for an email sign-up: a "credential" account holding the scrypt hash.
    await db.insert(account).values({
      id: `acc_${randomBytes(9).toString("base64url")}`,
      accountId: userId,
      providerId: "credential",
      userId,
      password: await hashPassword(DEMO_LOGIN.password),
    });
  }
  await resetDemoProfile(db, userId);
  return existing ? "reset" : "created";
}

/** Asha's profile as the README describes it, and no remembered notes from earlier visitors. */
async function resetDemoProfile(db: Db, userId: string) {
  await saveProfile(db, userId, {
    displayName: "Asha",
    city: "Bengaluru",
    locality: "Indiranagar",
    addressLine: "12th Main, near the metro",
    diet: "veg",
    allergens: ["peanut"],
    budget: 600,
  });
  await db.delete(preferences).where(eq(preferences.userId, userId));
}

/**
 * Everyone who tries the README's demo login shares this one account, so each sign-in starts where the
 * README says: Asha's profile, no remembered notes, an empty cart and no open group order, instead of
 * whatever the last visitor left (found by testing: the second person's Genie showed the first person's
 * cart, and a changed city or allergy would have carried over too). Orders stay: they're history.
 * Other accounts are untouched.
 */
export async function resetDemoOnSignIn(db: Db, userId: string, now = new Date()): Promise<boolean> {
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  if (u?.email !== DEMO_LOGIN.email) return false;
  await resetDemoProfile(db, userId);
  await db.delete(cartItems).where(eq(cartItems.userId, userId));
  await db.update(carts).set({ restaurantId: null, updatedAt: now }).where(eq(carts.userId, userId));
  const { closeGroup } = await import("./group");
  await closeGroup(db, userId, now);
  return true;
}
