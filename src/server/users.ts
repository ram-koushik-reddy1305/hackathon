import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "@/db/client";
import { user } from "@/db/schema";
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
