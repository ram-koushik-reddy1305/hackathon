import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { apiTokens } from "@/db/schema";

/**
 * Personal access tokens for MCP clients ("Authorization: Bearer twg_...").
 * Only a SHA-256 hash is stored, so a database leak doesn't leak usable tokens.
 * Tokens are random (256 bits), so a fast hash is fine; no salt or slow hash needed.
 */
const PREFIX = "twg_";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createToken(db: Db, userId: string, name: string) {
  const token = `${PREFIX}${randomBytes(32).toString("base64url")}`;
  const id = `tok_${randomBytes(8).toString("base64url")}`;
  await db.insert(apiTokens).values({
    id,
    userId,
    name: name.slice(0, 60) || "MCP client",
    tokenHash: hashToken(token),
    prefix: token.slice(0, 12),
  });
  return { id, token };
}

/* ------------------------------------------------------------------
 * Genie's own short-lived tokens. Genie calls our MCP server over HTTP
 * like any other client; for that it gets a token that names the
 * signed-in user, is signed with the server secret, and expires in
 * 10 minutes. Nothing is stored for these.
 * ------------------------------------------------------------------ */
const GENIE_PREFIX = "gni_";
const GENIE_TTL_MS = 10 * 60_000;
const devSecret = randomBytes(32).toString("hex"); // local dev without BETTER_AUTH_SECRET

function signingSecret(): string {
  return process.env.BETTER_AUTH_SECRET || devSecret;
}

function sign(payload: string): string {
  return createHmac("sha256", signingSecret()).update(payload).digest("base64url");
}

/**
 * The code place_order hands out when an order above ₹2,000 needs a second
 * yes. Derived from the confirmation id with the server secret, so it can't
 * be guessed: the only way to get it is the refusal that tells the agent to
 * ask the user again. Nothing is stored.
 */
export function reconfirmCode(confirmationId: string): string {
  return `rcf_${sign(`reconfirm:${confirmationId}`).slice(0, 22)}`;
}

export function mintGenieToken(userId: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, exp: now + GENIE_TTL_MS })).toString("base64url");
  return `${GENIE_PREFIX}${payload}.${sign(payload)}`;
}

export function verifyGenieToken(token: string, now = Date.now()): string | null {
  if (!token.startsWith(GENIE_PREFIX)) return null;
  const [payload, sig] = token.slice(GENIE_PREFIX.length).split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u: string; exp: number };
    return typeof u === "string" && typeof exp === "number" && exp > now ? u : null;
  } catch {
    return null;
  }
}

/** Returns the user id for a valid, unrevoked token, or null. */
export async function resolveToken(db: Db, token: string): Promise<string | null> {
  if (token.startsWith(GENIE_PREFIX)) return verifyGenieToken(token);
  if (!token.startsWith(PREFIX) || token.length < 40) return null;
  const [row] = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt)))
    .limit(1);
  if (!row) return null;
  // Record usage at most every 5 minutes to avoid a write on every call.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 5 * 60_000) {
    await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id));
  }
  return row.userId;
}

export async function listTokens(db: Db, userId: string) {
  const rows = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt), isNull(apiTokens.grantId)))
    .orderBy(desc(apiTokens.createdAt));
  return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, created_at: r.createdAt, last_used_at: r.lastUsedAt }));
}

export async function revokeToken(db: Db, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  return rows.length > 0;
}
