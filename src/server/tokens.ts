import { createHash, randomBytes } from "node:crypto";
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

/** Returns the user id for a valid, unrevoked token, or null. */
export async function resolveToken(db: Db, token: string): Promise<string | null> {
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
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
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
