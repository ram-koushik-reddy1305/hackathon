import { and, eq } from "drizzle-orm";
import { cartItems, carts } from "@/db/schema";
import { effectiveAllergens } from "@/domain/allergens";
import { TwiggyError } from "@/domain/errors";
import { deliveryEta } from "@/domain/geo";
import { availability } from "@/domain/hours";
import { cartTotals, describeWarning, MAX_QTY_PER_ITEM, orderWarnings } from "@/domain/pricing";
import { checkDishForUser } from "@/domain/safety";
import { describeAvailability } from "@/domain/search";
import type { Dish, Restaurant } from "@/domain/types";
import type { Ctx } from "./context";

export interface CartLine {
  dish: Dish;
  quantity: number;
}

/** The raw cart: restaurant plus lines, resolved against the catalog. */
export async function loadCart(ctx: Ctx): Promise<{ restaurant: Restaurant | null; lines: CartLine[] }> {
  const [cart] = await ctx.db.select().from(carts).where(eq(carts.userId, ctx.userId)).limit(1);
  const rows = await ctx.db.select().from(cartItems).where(eq(cartItems.userId, ctx.userId));
  const lines = rows
    .map((r) => ({ dish: ctx.catalog.dishById.get(r.dishId), quantity: r.quantity }))
    .filter((l): l is CartLine => Boolean(l.dish))
    .sort((a, b) => a.dish.id.localeCompare(b.dish.id));
  const restaurant = cart?.restaurantId && lines.length ? (ctx.catalog.restaurantById.get(cart.restaurantId) ?? null) : null;
  return { restaurant, lines };
}

/** The cart as users and agents see it, including what ordering it now would mean. */
export async function viewCart(ctx: Ctx) {
  const { restaurant, lines } = await loadCart(ctx);
  const totals = cartTotals(lines.map((l) => ({ price: l.dish.price, quantity: l.quantity })));
  const warnings = orderWarnings(totals.total, ctx.profile.budget);
  let eta: number | null = null;
  let avail = null;
  if (restaurant && lines.length) {
    const a = availability(restaurant, ctx.now);
    avail = describeAvailability(a);
    const prep = Math.max(...lines.map((l) => l.dish.prepMinutes));
    eta = deliveryEta(prep, restaurant, ctx.profile.address).etaMinutes + (a.state === "opens_later" ? a.opensInMinutes : 0);
  }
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
    })),
    item_count: lines.reduce((s, l) => s + l.quantity, 0),
    subtotal: totals.subtotal,
    delivery_fee: totals.deliveryFee,
    total: totals.total,
    eta_minutes: eta,
    budget: { per_order: ctx.profile.budget, remaining: ctx.profile.budget - totals.total },
    warnings: warnings.map((w) => ({ code: w, message: describeWarning(w, totals.total, ctx.profile.budget) })),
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
  const existing = current.restaurant?.id === restaurant.id ? current.lines.find((l) => l.dish.id === dish.id) : undefined;
  assertQuantity((existing?.quantity ?? 0) + quantity, false);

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
  if (!lines.some((l) => l.dish.id === input.dishId)) {
    throw new TwiggyError("NOT_FOUND", `Dish ${input.dishId} is not in the cart.`);
  }
  const where = and(eq(cartItems.userId, ctx.userId), eq(cartItems.dishId, input.dishId));
  if (input.quantity === 0) await ctx.db.delete(cartItems).where(where);
  else await ctx.db.update(cartItems).set({ quantity: input.quantity }).where(where);
  await ctx.db.update(carts).set({ updatedAt: ctx.now }).where(eq(carts.userId, ctx.userId));
  return viewCart(ctx);
}

export async function clearCart(ctx: Ctx) {
  await ctx.db.delete(cartItems).where(eq(cartItems.userId, ctx.userId));
  await ctx.db.update(carts).set({ restaurantId: null, updatedAt: ctx.now }).where(eq(carts.userId, ctx.userId));
}
