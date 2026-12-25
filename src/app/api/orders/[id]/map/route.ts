import { and, eq } from "drizzle-orm";
import { orders } from "@/db/schema";
import { TwiggyError } from "@/domain/errors";
import { haversineKm, ROAD_FACTOR } from "@/domain/geo";
import { commerceRoute } from "@/server/http";

/**
 * The two ends of an order's delivery, for the map on the order: the restaurant, and the address the
 * order was placed to (kept on the order, so a later change of address doesn't move it). Your own
 * orders only.
 */
export const GET = commerceRoute<{ id: string }>("order_map", async (ctx, _req, p) => {
  const [row] = await ctx.db
    .select({ restaurantId: orders.restaurantId, address: orders.address })
    .from(orders)
    .where(and(eq(orders.id, p.id), eq(orders.userId, ctx.userId)))
    .limit(1);
  const r = row && ctx.catalog.restaurantById.get(row.restaurantId);
  if (!row || !r) throw new TwiggyError("NOT_FOUND", "No order with that id.");
  return {
    restaurant: { name: r.name, lat: r.lat, lng: r.lng },
    home: { label: row.address.label, lat: row.address.lat, lng: row.address.lng },
    road_km: Math.round(haversineKm(r, row.address) * ROAD_FACTOR * 10) / 10,
  };
});
