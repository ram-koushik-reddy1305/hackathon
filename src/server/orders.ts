import { and, desc, eq, isNull } from "drizzle-orm";
import { orders } from "@/db/schema";
import { TwiggyError } from "@/domain/errors";
import { formatIst } from "@/domain/hours";
import { canCancel, statusAt, timelineWithTimes, type TimelineInput } from "@/domain/lifecycle";
import type { Catalog } from "@/domain/search";
import type { Ctx } from "./context";

type OrderRow = typeof orders.$inferSelect;

/**
 * Demo speed shortens the kitchen and the ride, not the clock on the wall: an order placed while the
 * restaurant is closed waits until it really opens (its wait is scaled back up by the speed), then plays
 * out fast. Otherwise a 6 pm restaurant would "deliver" at 4:30 pm (found by testing).
 */
function timelineInput(o: OrderRow, speed: number): TimelineInput {
  return {
    placedAt: o.placedAt,
    waitMinutes: o.waitMinutes * speed,
    prepMinutes: o.prepMinutes,
    travelMinutes: o.travelMinutes,
    cancelledAt: o.cancelledAt,
  };
}

/** An order with its live status, computed by the simulator for this moment. */
export function orderView(o: OrderRow, catalog: Catalog, now: Date, speed: number) {
  const input = timelineInput(o, speed);
  const status = statusAt(input, now, speed);
  const steps = timelineWithTimes(input, speed);
  const delivered = steps.at(-1)!.at;
  const restaurantName = catalog.restaurantById.get(o.restaurantId)?.name ?? o.restaurantId;
  const opensAt = o.waitMinutes > 0 ? new Date(o.placedAt.getTime() + o.waitMinutes * 60_000) : null;
  return {
    order_id: o.id,
    status,
    placed_at: o.placedAt.toISOString(),
    restaurant: { id: o.restaurantId, name: restaurantName },
    lines: o.lines.map((l) => ({ dish_id: l.dishId, name: l.name, price: l.price, quantity: l.quantity, line_total: l.lineTotal })),
    total: o.total,
    deliver_to: { area: o.address.label, line: o.address.line },
    eta_minutes: o.etaMinutes,
    ...(opensAt
      ? {
          scheduled_for: opensAt.toISOString(),
          scheduled_note: `Ordered while ${restaurantName} was closed: the kitchen starts when it opens at ${formatIst(opensAt)} IST.`,
        }
      : {}),
    ...(status === "CANCELLED"
      ? { cancelled_at: o.cancelledAt!.toISOString(), cancel_reason: o.cancelReason }
      : {
          arrives_at: delivered.toISOString(),
          arrives_at_ist: formatIst(delivered),
          minutes_remaining: Math.max(0, Math.ceil((delivered.getTime() - now.getTime()) / 60_000)),
        }),
    timeline: steps.map((s) => ({ status: s.status, at: s.at.toISOString(), done: status !== "CANCELLED" && s.at <= now })),
    can_cancel: canCancel(status),
    simulation: { speed, note: speed === 1 ? "Real time." : `Status runs at ${speed}x speed for demos.` },
  };
}

async function findOrder(ctx: Ctx, orderId: string): Promise<OrderRow> {
  const [row] = await ctx.db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, ctx.userId)))
    .limit(1);
  if (!row) throw new TwiggyError("NOT_FOUND", `No order ${orderId} for this user.`);
  return row;
}

export async function trackOrder(ctx: Ctx, orderId: string) {
  return orderView(await findOrder(ctx, orderId), ctx.catalog, ctx.now, ctx.simSpeed);
}

export async function listOrders(ctx: Ctx, limit = 10) {
  const rows = await ctx.db
    .select()
    .from(orders)
    .where(eq(orders.userId, ctx.userId))
    .orderBy(desc(orders.placedAt))
    .limit(Math.min(Math.max(limit, 1), 50));
  return rows.map((o) => orderView(o, ctx.catalog, ctx.now, ctx.simSpeed));
}

/** Cancel until the kitchen starts cooking. Cancelling twice is harmless. */
export async function cancelOrder(ctx: Ctx, orderId: string, reason?: string) {
  const o = await findOrder(ctx, orderId);
  const status = statusAt(timelineInput(o, ctx.simSpeed), ctx.now, ctx.simSpeed);
  if (status === "CANCELLED") return orderView(o, ctx.catalog, ctx.now, ctx.simSpeed);
  if (!canCancel(status)) {
    throw new TwiggyError("CANCEL_NOT_ALLOWED", `The order is already ${status.toLowerCase().replace(/_/g, " ")}.`, { status });
  }
  await ctx.db
    .update(orders)
    .set({ cancelledAt: ctx.now, cancelReason: reason?.slice(0, 200) ?? "Cancelled by user" })
    .where(and(eq(orders.id, o.id), eq(orders.userId, ctx.userId), isNull(orders.cancelledAt)));
  return trackOrder(ctx, orderId);
}
