import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { dishes, restaurants } from "@/db/schema";
import { errorResponse } from "@/server/http";

/** Liveness plus a database check, used by the smoke tests. */
export async function GET() {
  await connection(); // always run at request time, never prerendered
  try {
    const db = await getDb();
    const [[r], [d]] = await Promise.all([
      db.select({ n: sql<number>`count(*)::int` }).from(restaurants),
      db.select({ n: sql<number>`count(*)::int` }).from(dishes),
    ]);
    return Response.json({
      ok: true,
      restaurants: r.n,
      dishes: d.n,
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
      time: new Date().toISOString(),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
