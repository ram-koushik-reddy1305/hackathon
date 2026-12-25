import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { rateLimits } from "@/db/schema";
import { TwiggyError } from "@/domain/errors";

/**
 * Rate limits, counted in Postgres so they hold across serverless instances
 * (an in-memory counter starts from zero in every new instance). Fixed windows:
 * one row per key and one atomic upsert per request.
 *
 * The limits are generous on purpose. They stop runaway loops and floods, not
 * ordinary agents: a test harness creating a user per task, or an assistant
 * making a dozen tool calls a minute, stays far below them.
 */
export interface Limit {
  max: number;
  windowS: number;
}

export const LIMITS = {
  /** Genie turns per user per minute. Each turn can make several model calls. The demo account is shared. */
  chat: { max: 30, windowS: 60 },
  /** MCP requests per user per minute, Genie's own included (a Genie turn makes about ten). */
  mcp: { max: 600, windowS: 60 },
  /** Test users per address per 10 minutes, from POST /api/eval/token. */
  evalToken: { max: 120, windowS: 600 },
  /** App registrations per address per hour (an app registers once per connection). */
  oauthRegister: { max: 30, windowS: 3600 },
} satisfies Record<string, Limit>;

export interface Verdict {
  allowed: boolean;
  count: number;
  /** Seconds until the window resets. */
  retryAfterS: number;
}

/** Count one request against `key`, and say whether it is within the limit. */
export async function hit(db: Db, key: string, limit: Limit, now = new Date()): Promise<Verdict> {
  const windowMs = limit.windowS * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  // In ON CONFLICT DO UPDATE, the table's columns are the stored row and `excluded` is this request's row.
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.windowStart} = excluded.window_start then ${rateLimits.count} + 1 else 1 end`,
        windowStart: sql`excluded.window_start`,
      },
    })
    .returning({ count: rateLimits.count });
  const retryAfterS = Math.max(1, Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000));
  return { allowed: row.count <= limit.max, count: row.count, retryAfterS };
}

/**
 * Like `hit`, but a failure of the limiter itself (say, the database is slow to
 * answer) lets the request through: a limiter must never be the outage.
 */
export async function check(db: Db, key: string, limit: Limit, now = new Date()): Promise<Verdict | null> {
  try {
    return await hit(db, key, limit, now);
  } catch (e) {
    console.error("[rate-limit] check failed; letting the request through:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Throws RATE_LIMITED (HTTP 429 with Retry-After) once `key` is over its limit. */
export async function enforce(db: Db, key: string, limit: Limit, message: string) {
  const v = await check(db, key, limit);
  if (v && !v.allowed) {
    throw new TwiggyError("RATE_LIMITED", `${message} Try again in ${v.retryAfterS} seconds.`, { retry_after_s: v.retryAfterS });
  }
}

/** The caller's address, for limits on endpoints that have no user yet. Vercel puts it first in x-forwarded-for. */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}
