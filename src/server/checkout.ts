import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { orderPreviews, orders, type PreviewSnapshot } from "@/db/schema";
import {
  checkPreview,
  CONFIRMATION_TTL_MINUTES,
  newConfirmationId,
  newOrderId,
} from "@/domain/confirmation";
import { TwiggyError } from "@/domain/errors";
import { deliveryEta } from "@/domain/geo";
import { availability, formatIst } from "@/domain/hours";
import { cartTotals, describeWarning, HIGH_VALUE_THRESHOLD, orderWarnings, type OrderWarning } from "@/domain/pricing";
import { checkDishForUser } from "@/domain/safety";
import { clearCart, farAwayNote, fingerprintOf, loadCart, type CartLine } from "./cart";
import { markGroupPlaced } from "./group";
import type { Ctx } from "./context";
import { orderView } from "./orders";
import { reconfirmCode } from "./tokens";

/**
 * Re-check every line at checkout: a profile may have changed since the dish
 * was added. A friend's dish in a group order is checked against their profile.
 */
function assertLinesSafe(ctx: Ctx, lines: CartLine[]) {
  for (const l of lines) {
    const v = checkDishForUser(l.dish, l.owner?.profile ?? ctx.profile);
    const what = l.owner ? `${l.dish.name} (${l.owner.name}'s pick)` : `${l.dish.name} in the cart`;
    if (!v.safe) throw new TwiggyError(v.code, `${what} ${v.reasons.join("; and it ")}.`, { dish_id: l.dish.id });
  }
}

/**
 * Step 1 of 2. Builds a preview from the current cart, stores an exact snapshot,
 * and returns a confirmation id. Nothing is ordered yet.
 */
export async function previewOrder(ctx: Ctx) {
  const { restaurant, lines } = await loadCart(ctx);
  if (!restaurant || lines.length === 0) throw new TwiggyError("CART_EMPTY", "The cart is empty.");
  assertLinesSafe(ctx, lines);

  const a = availability(restaurant, ctx.now);
  if (a.state === "closed_today") throw new TwiggyError("RESTAURANT_CLOSED", `${restaurant.name} is closed today.`);
  const waitMinutes = a.state === "opens_later" ? a.opensInMinutes : 0;

  const totals = cartTotals(lines.map((l) => ({ price: l.dish.price, quantity: l.quantity })));
  const prep = Math.max(...lines.map((l) => l.dish.prepMinutes));
  const eta = deliveryEta(prep, restaurant, ctx.profile.address);
  const warnings = orderWarnings(totals.total, ctx.profile.budget);

  const snapshot: PreviewSnapshot = {
    restaurant: { id: restaurant.id, name: restaurant.name, city: restaurant.city },
    lines: lines.map((l) => ({
      dishId: l.dish.id,
      name: l.owner ? `${l.dish.name}, for ${l.owner.name}` : l.dish.name,
      price: l.dish.price,
      quantity: l.quantity,
      lineTotal: l.dish.price * l.quantity,
    })),
    ...totals,
    address: { label: ctx.profile.address.label, line: ctx.profile.addressLine, lat: ctx.profile.address.lat, lng: ctx.profile.address.lng },
    prepMinutes: prep,
    travelMinutes: eta.travelMinutes,
    waitMinutes,
    etaMinutes: waitMinutes + eta.etaMinutes,
    scheduledFor: a.state === "opens_later" ? a.opensAt.toISOString() : null,
    warnings,
    deliveryNote: farAwayNote(restaurant, ctx.profile, prep),
  };
  const id = newConfirmationId();
  const expiresAt = new Date(ctx.now.getTime() + CONFIRMATION_TTL_MINUTES * 60_000);
  await ctx.db.insert(orderPreviews).values({
    id,
    userId: ctx.userId,
    restaurantId: restaurant.id,
    cartFingerprint: fingerprintOf(restaurant.id, lines),
    snapshot,
    total: totals.total,
    warnings,
    createdAt: ctx.now,
    expiresAt,
  });
  return previewView(id, expiresAt, snapshot, ctx.profile.budget, ctx.now);
}

export function previewView(id: string, expiresAt: Date, s: PreviewSnapshot, budget: number, now: Date) {
  const warnings = s.warnings as OrderWarning[];
  const ack = warnings.length ? ` with acknowledge: ${JSON.stringify(warnings)}` : "";
  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: Math.max(0, Math.round((expiresAt.getTime() - now.getTime()) / 1000)),
    restaurant: { id: s.restaurant.id, name: s.restaurant.name },
    lines: s.lines.map((l) => ({ dish_id: l.dishId, name: l.name, price: l.price, quantity: l.quantity, line_total: l.lineTotal })),
    subtotal: s.subtotal,
    delivery_fee: s.deliveryFee,
    total: s.total,
    deliver_to: { area: s.address.label, line: s.address.line },
    eta_minutes: s.etaMinutes,
    ...(s.deliveryNote ? { delivery_note: s.deliveryNote } : {}),
    ...(s.scheduledFor
      ? { scheduled_for: s.scheduledFor, schedule_note: `The restaurant opens at ${formatIst(new Date(s.scheduledFor))} IST; the order will be prepared then.` }
      : {}),
    warnings: warnings.map((w) => ({ code: w, message: describeWarning(w, s.total, budget) })),
    requires_acknowledgement: warnings,
    next_step:
      `Show this preview to the user and ask them to confirm. Only after an explicit yes, call place_order with confirmation_id "${id}"${ack}.` +
      (warnings.length ? " Each warning must be shown to the user and accepted explicitly." : "") +
      (warnings.includes("HIGH_VALUE")
        ? ` Above ₹${HIGH_VALUE_THRESHOLD}, place_order first answers RECONFIRM_REQUIRED with a reconfirm_code: ask the user to confirm once more, and only after a second yes call place_order again with that code.`
        : ""),
  };
}

/**
 * Step 2 of 2. Places the order for a preview the user confirmed.
 *
 * No multi-statement transaction is needed:
 *  1. one conditional UPDATE claims the confirmation id (atomic in Postgres),
 *  2. the order is inserted from the stored snapshot, never from the live cart,
 *  3. a retry with the same id finds the claimed preview and returns the same order.
 */
export async function placeOrder(ctx: Ctx, input: { confirmationId?: string; acknowledge?: string[]; reconfirmCode?: string }) {
  if (!input.confirmationId) {
    throw new TwiggyError("CONFIRMATION_REQUIRED", "place_order needs the confirmation_id returned by preview_order.");
  }
  const [preview] = await ctx.db.select().from(orderPreviews).where(eq(orderPreviews.id, input.confirmationId)).limit(1);
  const { restaurant, lines } = await loadCart(ctx);
  const check = checkPreview(
    preview && {
      id: preview.id,
      userId: preview.userId,
      cartFingerprint: preview.cartFingerprint,
      total: preview.total,
      // The bill's own warnings, plus any the user's current budget now raises (it may have been lowered
      // since the bill was made): each needs the user's explicit OK.
      warnings: [...new Set([...(preview.warnings as OrderWarning[]), ...orderWarnings(preview.total, ctx.profile.budget)])],
      expiresAt: preview.expiresAt,
      usedAt: preview.usedAt,
      orderId: preview.orderId,
    },
    {
      userId: ctx.userId,
      now: ctx.now,
      currentFingerprint: restaurant && lines.length ? fingerprintOf(restaurant.id, lines) : null,
      acknowledged: input.acknowledge ?? [],
      reconfirm: { expected: preview ? reconfirmCode(preview.id) : "", given: input.reconfirmCode },
    },
  );
  if (check.kind === "already_placed") return { ...(await orderFromPreview(ctx, preview!)), already_placed: true };

  // The bill named a delivery address. If the profile's address has changed since (a move to another
  // city, say), placing it would send the food to the old one: a new bill has to be made and shown.
  const billTo = preview!.snapshot.address;
  const current = ctx.profile.address;
  const currentLine = ctx.profile.addressLine ?? "";
  if (billTo.label !== current.label || billTo.lat !== current.lat || billTo.lng !== current.lng || (billTo.line ?? "") !== currentLine) {
    throw new TwiggyError(
      "ADDRESS_CHANGED_SINCE_PREVIEW",
      `This bill delivers to ${billTo.label}${billTo.line ? `, ${billTo.line}` : ""}, but the user's address is now ${current.label}${currentLine ? `, ${currentLine}` : ""}.`,
      { bill_address: billTo.label, current_address: current.label },
    );
  }

  // Re-check the rules that could have changed since the preview.
  const r = ctx.catalog.restaurantById.get(preview!.restaurantId)!;
  if (availability(r, ctx.now).state === "closed_today") throw new TwiggyError("RESTAURANT_CLOSED", `${r.name} is closed today.`);
  assertLinesSafe(ctx, lines);

  const orderId = newOrderId();
  const claimed = await ctx.db
    .update(orderPreviews)
    .set({ usedAt: ctx.now, orderId })
    .where(
      and(
        eq(orderPreviews.id, preview!.id),
        eq(orderPreviews.userId, ctx.userId),
        isNull(orderPreviews.usedAt),
        gt(orderPreviews.expiresAt, ctx.now),
      ),
    )
    .returning({ id: orderPreviews.id });
  if (claimed.length === 0) {
    // Lost a race with a concurrent call using the same id: return that call's order.
    const [again] = await ctx.db.select().from(orderPreviews).where(eq(orderPreviews.id, preview!.id)).limit(1);
    if (again?.usedAt && again.orderId) return { ...(await orderFromPreview(ctx, again)), already_placed: true };
    throw new TwiggyError("CONFIRMATION_EXPIRED", "This order preview has expired.");
  }
  // One yes, one order: the user's other open bills can no longer be placed. Otherwise a second bill
  // made earlier would become placeable again as soon as the cart matched it (found by testing).
  await ctx.db
    .update(orderPreviews)
    .set({ expiresAt: new Date(ctx.now.getTime() - 1) })
    .where(and(eq(orderPreviews.userId, ctx.userId), isNull(orderPreviews.usedAt), ne(orderPreviews.id, preview!.id)));
  const view = await orderFromPreview(ctx, { ...preview!, usedAt: ctx.now, orderId });
  await markGroupPlaced(ctx.db, ctx.userId, preview!.restaurantId, orderId, ctx.now);
  await clearCart(ctx);
  return { ...view, already_placed: false };
}

/** Create the order row from a claimed preview (idempotent), then return it. */
async function orderFromPreview(ctx: Ctx, preview: typeof orderPreviews.$inferSelect) {
  const s = preview.snapshot;
  const placedAt = preview.usedAt ?? ctx.now;
  await ctx.db
    .insert(orders)
    .values({
      id: preview.orderId!,
      userId: preview.userId,
      restaurantId: preview.restaurantId,
      previewId: preview.id,
      lines: s.lines,
      subtotal: s.subtotal,
      deliveryFee: s.deliveryFee,
      total: s.total,
      address: s.address,
      prepMinutes: s.prepMinutes,
      travelMinutes: s.travelMinutes,
      // Wait until the restaurant really opens, counted from when the order was placed (not the preview).
      waitMinutes: s.scheduledFor ? Math.max(0, Math.ceil((new Date(s.scheduledFor).getTime() - placedAt.getTime()) / 60_000)) : s.waitMinutes,
      etaMinutes: s.etaMinutes,
      placedAt,
    })
    .onConflictDoNothing();
  const [row] = await ctx.db.select().from(orders).where(eq(orders.id, preview.orderId!)).limit(1);
  return orderView(row, ctx.catalog, ctx.now, ctx.simSpeed);
}
