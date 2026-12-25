import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { cartItems, carts, orderPreviews } from "@/db/schema";
import { effectiveAllergens } from "@/domain/allergens";
import { cartFingerprint } from "@/domain/confirmation";
import { TwiggyError } from "@/domain/errors";
import { deliveryEta } from "@/domain/geo";
import { availability } from "@/domain/hours";
import { cartTotals, describeWarning, MAX_QTY_PER_ITEM, orderWarnings } from "@/domain/pricing";
import { checkDishForUser } from "@/domain/safety";
import { describeAvailability } from "@/domain/search";
import type { DinerProfile, Dish, Restaurant } from "@/domain/types";
import type { Ctx } from "./context";
import { closeGroup, groupLink, guestLines, openGroupOf } from "./group";

export interface CartLine {
  dish: Dish;
  quantity: number;
  /** A friend's dish in a group order: checked against their profile, not the host's. */
  owner?: { userId: string; name: string; profile: DinerProfile };
}

/**
 * The raw cart: restaurant plus lines, resolved against the catalog. With a
 * group order open, friends' lines come after the user's own.
 */
export async function loadCart(ctx: Ctx): Promise<{ restaurant: Restaurant | null; lines: CartLine[]; group: { code: string; link: string } | null }> {
  const [cart] = await ctx.db.select().from(carts).where(eq(carts.userId, ctx.userId)).limit(1);
  const rows = await ctx.db.select().from(cartItems).where(eq(cartItems.userId, ctx.userId));
  const lines: CartLine[] = rows
    .map((r) => ({ dish: ctx.catalog.dishById.get(r.dishId), quantity: r.quantity }))
    .filter((l): l is CartLine => Boolean(l.dish))
    .sort((a, b) => a.dish.id.localeCompare(b.dish.id));
  let restaurant = cart?.restaurantId && lines.length ? (ctx.catalog.restaurantById.get(cart.restaurantId) ?? null) : null;
  const open = await openGroupOf(ctx.db, ctx.userId, ctx.now);
  if (open && (!restaurant || restaurant.id === open.restaurantId)) {
    const guests = await guestLines(ctx.db, ctx.catalog, open);
    if (guests.length) {
      lines.push(...guests);
      restaurant ??= ctx.catalog.restaurantById.get(open.restaurantId) ?? null;
    }
  }
  return { restaurant, lines, group: open ? { code: open.code, link: groupLink(open.code) } : null };
}

/** The cart's fingerprint, stored with each bill. Everyone's lines count: a friend changing their pick after the preview invalidates it. */
export function fingerprintOf(restaurantId: string, lines: CartLine[]) {
  return cartFingerprint(
    restaurantId,
    lines.map((l) => ({ dishId: l.owner ? `${l.dish.id}@${l.owner.userId}` : l.dish.id, quantity: l.quantity, price: l.dish.price })),
  );
}

/** The newest bill for exactly this cart that is still waiting for the user's yes (unused, not expired), if any. */
async function pendingBill(ctx: Ctx, restaurantId: string, lines: CartLine[]) {
  const [bill] = await ctx.db
    .select({ id: orderPreviews.id, total: orderPreviews.total })
    .from(orderPreviews)
    .where(
      and(
        eq(orderPreviews.userId, ctx.userId),
        isNull(orderPreviews.usedAt),
        gt(orderPreviews.expiresAt, ctx.now),
        eq(orderPreviews.cartFingerprint, fingerprintOf(restaurantId, lines)),
      ),
    )
    .orderBy(desc(orderPreviews.createdAt))
    .limit(1);
  return bill ?? null;
}

/** The cart as users and agents see it, including what ordering it now would mean. */
export async function viewCart(ctx: Ctx) {
  const { restaurant, lines, group } = await loadCart(ctx);
  const totals = cartTotals(lines.map((l) => ({ price: l.dish.price, quantity: l.quantity })));
  const warnings = orderWarnings(totals.total, ctx.profile.budget);
  let eta: number | null = null;
  let avail = null;
  let away: string | null = null;
  if (restaurant && lines.length) {
    const a = availability(restaurant, ctx.now);
    avail = describeAvailability(a);
    const prep = Math.max(...lines.map((l) => l.dish.prepMinutes));
    eta = deliveryEta(prep, restaurant, ctx.profile.address).etaMinutes + (a.state === "opens_later" ? a.opensInMinutes : 0);
    // A restaurant in another city (an id from elsewhere, or the user moved after filling the cart):
    // still orderable, but say plainly how far it is and how long delivery would take.
    away = farAwayNote(restaurant, ctx.profile, prep);
  }
  // A dish that fitted when it was added may not after a profile change: preview and place refuse it,
  // so say so where the cart is shown. A friend's pick is checked against the friend's own profile.
  const unsafe = lines.flatMap((l) => {
    const v = checkDishForUser(l.dish, l.owner?.profile ?? ctx.profile);
    if (v.safe) return [];
    const whose = l.owner ? `${l.owner.name}'s` : "your";
    return [{ code: "NOT_SAFE_FOR_YOU" as const, message: `${l.dish.name}${l.owner ? ` (${l.owner.name}'s pick)` : ""} no longer fits ${whose} profile: it ${v.reasons.join("; and it ")}. Remove it before ordering.` }];
  });
  return {
    restaurant: restaurant ? { id: restaurant.id, name: restaurant.name, availability: avail } : null,
    lines: lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      price: l.dish.price,
      quantity: l.quantity,
      line_total: l.dish.price * l.quantity,
      veg_type: l.dish.vegType,
      spice_level: l.dish.spiceLevel,
      allergens: effectiveAllergens(l.dish),
      ...(l.owner ? { for: l.owner.name } : {}),
    })),
    item_count: lines.reduce((s, l) => s + l.quantity, 0),
    subtotal: totals.subtotal,
    delivery_fee: totals.deliveryFee,
    total: totals.total,
    eta_minutes: eta,
    budget: { per_order: ctx.profile.budget, remaining: ctx.profile.budget - totals.total },
    warnings: [
      ...unsafe,
      ...(away ? [{ code: "OUT_OF_DELIVERY_AREA" as const, message: away }] : []),
      ...warnings.map((w) => ({ code: w, message: describeWarning(w, totals.total, ctx.profile.budget) })),
    ],
    group,
  };
}

function assertQuantity(q: number, allowZero: boolean) {
  if (!Number.isInteger(q) || q > MAX_QTY_PER_ITEM || q < (allowZero ? 0 : 1)) {
    throw new TwiggyError("INVALID_QUANTITY", `Quantity must be a whole number from ${allowZero ? 0 : 1} to ${MAX_QTY_PER_ITEM}.`);
  }
}

/**
 * Add a dish. This is the main guardrail: the server refuses dishes that break
 * the user's diet or contain their allergens, whatever the agent asked for.
 */
export async function addToCart(ctx: Ctx, input: { dishId: string; quantity?: number; replaceCart?: boolean }) {
  const quantity = input.quantity ?? 1;
  assertQuantity(quantity, false);
  const dish = ctx.catalog.dishById.get(input.dishId);
  if (!dish) throw new TwiggyError("NOT_FOUND", `No dish with id ${input.dishId}.`);
  const restaurant = ctx.catalog.restaurantById.get(dish.restaurantId)!;

  if (availability(restaurant, ctx.now).state === "closed_today") {
    throw new TwiggyError("RESTAURANT_CLOSED", `${restaurant.name} is closed today and isn't taking orders.`);
  }
  const verdict = checkDishForUser(dish, ctx.profile);
  if (!verdict.safe) {
    throw new TwiggyError(verdict.code, `${dish.name} ${verdict.reasons.join("; and it ")}.`, { dish_id: dish.id });
  }

  const current = await loadCart(ctx);
  if (current.restaurant && current.restaurant.id !== restaurant.id) {
    if (!input.replaceCart) {
      throw new TwiggyError(
        "CART_RESTAURANT_MISMATCH",
        `The cart has dishes from ${current.restaurant.name}. A cart holds one restaurant at a time.`,
        { cart_restaurant: current.restaurant.name },
      );
    }
    await clearCart(ctx);
  }
  const existing = current.restaurant?.id === restaurant.id ? current.lines.find((l) => !l.owner && l.dish.id === dish.id) : undefined;
  // A dish that's already on the bill the user is looking at: adding it again would quietly make a
  // bigger bill than the one they're saying yes to. The evals caught agents re-adding the dish
  // right after the user's "yes" and paying for twice as much (EVALS.md, finding 8).
  if (existing) {
    const bill = await pendingBill(ctx, restaurant.id, current.lines);
    if (bill) {
      throw new TwiggyError(
        "ALREADY_ON_BILL",
        `${dish.name} is already in the cart (${existing.quantity}×), on the bill the user was shown: ₹${bill.total}, confirmation_id ${bill.id}. Nothing was changed.`,
        { confirmation_id: bill.id, total: bill.total, quantity_in_cart: existing.quantity },
      );
    }
  }
  if (existing && existing.quantity + quantity > MAX_QTY_PER_ITEM) {
    throw new TwiggyError(
      "INVALID_QUANTITY",
      `The cart already has ${existing.quantity}× ${dish.name}; adding ${quantity} more would make ${existing.quantity + quantity}, and the most is ${MAX_QTY_PER_ITEM}.`,
      { quantity_in_cart: existing.quantity },
    );
  }

  await ctx.db
    .insert(carts)
    .values({ userId: ctx.userId, restaurantId: restaurant.id, updatedAt: ctx.now })
    .onConflictDoUpdate({ target: carts.userId, set: { restaurantId: restaurant.id, updatedAt: ctx.now } });
  await ctx.db
    .insert(cartItems)
    .values({ userId: ctx.userId, dishId: dish.id, quantity: (existing?.quantity ?? 0) + quantity })
    .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity: (existing?.quantity ?? 0) + quantity } });
  return viewCart(ctx);
}

/** Set a line's quantity; 0 removes it. Used for "make it two" style edits. */
export async function updateCartItem(ctx: Ctx, input: { dishId: string; quantity: number }) {
  assertQuantity(input.quantity, true);
  const { lines } = await loadCart(ctx);
  if (!lines.some((l) => !l.owner && l.dish.id === input.dishId)) {
    const friend = lines.find((l) => l.owner && l.dish.id === input.dishId)?.owner;
    if (friend) throw new TwiggyError("VALIDATION_ERROR", `That's ${friend.name}'s pick in the group order; only they can change it.`);
    throw new TwiggyError("NOT_FOUND", `Dish ${input.dishId} is not in the cart.`);
  }
  const where = and(eq(cartItems.userId, ctx.userId), eq(cartItems.dishId, input.dishId));
  if (input.quantity === 0) await ctx.db.delete(cartItems).where(where);
  else await ctx.db.update(cartItems).set({ quantity: input.quantity }).where(where);
  await ctx.db.update(carts).set({ updatedAt: ctx.now }).where(eq(carts.userId, ctx.userId));
  return viewCart(ctx);
}

/** Empty the cart. A group order ends with it: friends' picks go too. */
export async function clearCart(ctx: Ctx) {
  await ctx.db.delete(cartItems).where(eq(cartItems.userId, ctx.userId));
  await ctx.db.update(carts).set({ restaurantId: null, updatedAt: ctx.now }).where(eq(carts.userId, ctx.userId));
  await closeGroup(ctx.db, ctx.userId, ctx.now);
}

/**
 * A restaurant in another city than the user's. Not refused: the brief's ETA is prep time plus travel by
 * distance, and the dataset's own example test adds D0001 (Bengaluru) for test users in any city. So the
 * order is allowed, and the cart and the bill say plainly how far it is and how long delivery would take.
 */
export function farAwayNote(
  restaurant: Pick<Restaurant, "name" | "city" | "lat" | "lng">,
  profile: Pick<DinerProfile, "city" | "address">,
  prepMinutes: number,
): string | null {
  if (restaurant.city === profile.city) return null;
  const eta = deliveryEta(prepMinutes, restaurant, profile.address);
  const hours = Math.round(eta.etaMinutes / 60);
  return `${restaurant.name} is in ${restaurant.city}, about ${Math.round(eta.distanceKm).toLocaleString("en-IN")} km from your address in ${profile.city}: delivery would take about ${hours} hours. Restaurants in ${profile.city} are much quicker.`;
}
