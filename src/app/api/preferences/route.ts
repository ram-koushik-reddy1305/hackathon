import { listPreferences } from "@/server/memory";
import { commerceRoute, readJson } from "@/server/http";
import { ops } from "@/server/operations";

export const GET = commerceRoute("list_preferences", async (ctx) => ({ preferences: await listPreferences(ctx.db, ctx.userId) }));

/** POST {"note": "likes it extra spicy"} (same as the remember_preference MCP tool). */
export const POST = commerceRoute("remember_preference", async (ctx, req) =>
  ops.remember_preference.run(ctx, ops.remember_preference.input.parse(await readJson(req))),
);
