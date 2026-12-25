import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { groupItems, groupOrders, orders } from "@/db/schema";
import { TwiggyError } from "@/domain/errors";
import { availability } from "@/domain/hours";
import { MAX_QTY_PER_ITEM } from "@/domain/pricing";
import { checkDishForUser } from "@/domain/safety";
import { describeAvailability, dishView, type Catalog } from "@/domain/search";
import type { CartLine } from "./cart";
import { simSpeedFromEnv, type Ctx } from "./context";
import { orderView } from "./orders";
import { getProfile, type StoredProfile } from "./profiles";

/**
 * Ordering with friends. The host shares a link to their cart; friends with a
 * Twiggy account open it and add their own dishes from the same restaurant.
 * Each friend's dish is checked against that friend's diet and allergies, when
 * it's added and again when the host previews and places the order, so a
 * vegetarian host can order a friend's chicken without anyone's guardrails
 * being bent. The host still previews and says yes, as for any order, and a
 * friend's change after the preview invalidates it (the cart fingerprint
 * includes everyone's lines).
 */

const GROUP_TTL_MS = 3 * 60 * 60_000;

type GroupRow = typeof groupOrders.$inferSelect;

export async function openGroupOf(db: Db, hostUserId: string, now: Date): Promise<GroupRow | null> {
  const [row] = await db
    .select()
    .from(groupOrders)
    .where(and(eq(groupOrders.hostUserId, hostUserId), isNull(groupOrders.closedAt), gt(groupOrders.expiresAt, now)))
    .limit(1);
  return row ?? null;
}

async function groupByCode(db: Db, code: string): Promise<GroupRow | null> {
  const [row] = await db.select().from(groupOrders).where(eq(groupOrders.code, code)).limit(1);
  return row ?? null;
}

const isOpen = (g: GroupRow, now: Date) => !g.closedAt && g.expiresAt > now;

/** Friends' lines for the host's cart, each with its owner's profile for the safety checks. */
export async function guestLines(db: Db, catalog: Catalog, group: GroupRow): Promise<CartLine[]> {
  const rows = await db.select().from(groupItems).where(eq(groupItems.code, group.code));
  if (!rows.length) return [];
  const owners = new Map<string, StoredProfile>();
  for (const id of new Set(rows.map((r) => r.userId))) {
    const p = await getProfile(db, id);
    if (p) owners.set(id, p);
  }
  const lines: CartLine[] = [];
  for (const r of rows) {
    const owner = owners.get(r.userId);
    const dish = catalog.dishById.get(r.dishId);
    if (owner && dish) lines.push({ dish, quantity: r.quantity, owner: { userId: r.userId, name: owner.displayName, profile: owner } });
  }
  return lines.sort((a, b) => (a.owner?.name ?? "").localeCompare(b.owner?.name ?? "") || a.dish.id.localeCompare(b.dish.id));
}

/**
 * The host placed the order: close their open group for that restaurant and
 * keep the picks, so friends' pages show what was ordered and follow the order.
 * Runs before clearCart, whose closeGroup then finds nothing open to drop.
 */
export async function markGroupPlaced(db: Db, hostUserId: string, restaurantId: string, orderId: string, now: Date) {
  await db
    .update(groupOrders)
    .set({ closedAt: now, orderId })
    .where(
      and(
        eq(groupOrders.hostUserId, hostUserId),
        eq(groupOrders.restaurantId, restaurantId),
        isNull(groupOrders.closedAt),
        gt(groupOrders.expiresAt, now),
      ),
    );
}

/** Close the host's open group, if any, and drop its picks (after stopping, switching restaurant or clearing the cart). */
export async function closeGroup(db: Db, hostUserId: string, now: Date) {
  const open = await db
    .update(groupOrders)
    .set({ closedAt: now })
    .where(and(eq(groupOrders.hostUserId, hostUserId), isNull(groupOrders.closedAt)))
    .returning({ code: groupOrders.code });
  if (open.length) await db.delete(groupItems).where(inArray(groupItems.code, open.map((g) => g.code)));
}

export function groupLink(code: string) {
  return `/g/${code}`;
}

/** Start sharing the cart (or return the link already shared). Needs a cart, which fixes the restaurant. */
export async function startGroup(ctx: Ctx, restaurantId: string | null) {
  if (!restaurantId) throw new TwiggyError("CART_EMPTY", "Add something to the cart first: the group orders from that restaurant.");
  const existing = await openGroupOf(ctx.db, ctx.userId, ctx.now);
  if (existing && existing.restaurantId === restaurantId) return groupSummary(ctx, existing);
  if (existing) await closeGroup(ctx.db, ctx.userId, ctx.now);
  const code = randomBytes(12).toString("base64url");
  const [row] = await ctx.db
    .insert(groupOrders)
    .values({ code, hostUserId: ctx.userId, restaurantId, expiresAt: new Date(ctx.now.getTime() + GROUP_TTL_MS) })
    .returning();
  return groupSummary(ctx, row);
}

function groupSummary(ctx: Ctx, g: GroupRow) {
  const r = ctx.catalog.restaurantById.get(g.restaurantId);
  return {
    code: g.code,
    link: groupLink(g.code),
    restaurant: { id: g.restaurantId, name: r?.name ?? g.restaurantId },
    expires_at: g.expiresAt.toISOString(),
    next_step: "Share the link. Friends log in to Twiggy, add their own dishes, and their picks appear in this cart. Then preview and place the order as usual.",
  };
}

/* ------------------------------------------------------- the guest side */

async function openGroupForGuest(db: Db, code: string, guestId: string, now: Date) {
  const g = await groupByCode(db, code);
  if (!g) throw new TwiggyError("NOT_FOUND", "This group order link doesn't exist.");
  if (!isOpen(g, now)) throw new TwiggyError("GROUP_CLOSED", "This group order is closed: it was placed, stopped or expired.");
  if (g.hostUserId === guestId) throw new TwiggyError("VALIDATION_ERROR", "This is your own group order: add dishes to your cart instead.");
  return g;
}

/** How a group order stands, for friends' pages. */
export type GroupState = "open" | "placed" | "stopped" | "expired";

function stateOf(g: GroupRow, now: Date): GroupState {
  if (isOpen(g, now)) return "open";
  if (g.orderId) return "placed";
  return g.closedAt ? "stopped" : "expired";
}

/**
 * The order a group became, as much of it as friends need: where it is and
 * when it arrives. Not the bill, the address line or the order id, which stay
 * the host's (only the host can track or cancel it).
 */
async function placedOrder(db: Db, catalog: Catalog, orderId: string, now: Date, speed: number) {
  const [row] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!row) return null;
  const o = orderView(row, catalog, now, speed);
  const coming = "arrives_at" in o ? o : null; // a cancelled order has no arrival time
  return {
    status: o.status,
    placed_at: o.placed_at,
    arrives_at: coming?.arrives_at ?? null,
    minutes_remaining: coming?.minutes_remaining ?? null,
    timeline: o.timeline,
  };
}

/** What a friend sees on the group page: the host, the menu marked for them, everyone's picks, and the order once placed. */
export async function groupForGuest(db: Db, catalog: Catalog, code: string, guest: StoredProfile, now: Date, speed = simSpeedFromEnv()) {
  const g = await groupByCode(db, code);
  if (!g) throw new TwiggyError("NOT_FOUND", "This group order link doesn't exist.");
  const host = await getProfile(db, g.hostUserId);
  const r = catalog.restaurantById.get(g.restaurantId)!;
  const a = availability(r, now);
  const picks = await guestLines(db, catalog, g);
  // Safe-for-you is the friend's; delivery time is to the host's address, where the order goes.
  const viewer = host ? { ...guest, address: host.address } : guest;
  const menu = (catalog.dishesByRestaurant.get(r.id) ?? [])
    .map((d) => dishView(d, r, viewer, a))
    .sort((x, y) => Number(y.safe_for_you) - Number(x.safe_for_you) || y.rating - x.rating);
  const state = stateOf(g, now);
  return {
    code: g.code,
    open: state === "open",
    state,
    yours: g.hostUserId === guest.userId,
    host: { name: host?.displayName ?? "Your friend", area: host?.address.label ?? "" },
    restaurant: { id: r.id, name: r.name, cuisine: r.cuisine, availability: describeAvailability(a) },
    mine: picks.filter((l) => l.owner?.userId === guest.userId).map((l) => ({ dish_id: l.dish.id, name: l.dish.name, price: l.dish.price, quantity: l.quantity })),
    others: picks.filter((l) => l.owner?.userId !== guest.userId).map((l) => ({ for: l.owner!.name, name: l.dish.name, quantity: l.quantity })),
    menu: state === "open" ? menu : [],
    order: state === "placed" && g.orderId ? await placedOrder(db, catalog, g.orderId, now, speed) : null,
  };
}

/** A friend sets how many of a dish they want (0 removes it). */
export async function setGuestItem(db: Db, catalog: Catalog, code: string, guest: StoredProfile, dishId: string, quantity: number, now: Date) {
  const g = await openGroupForGuest(db, code, guest.userId, now);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QTY_PER_ITEM) {
    throw new TwiggyError("INVALID_QUANTITY", `Quantity must be a whole number from 0 to ${MAX_QTY_PER_ITEM}.`);
  }
  const dish = catalog.dishById.get(dishId);
  if (!dish || dish.restaurantId !== g.restaurantId) throw new TwiggyError("NOT_FOUND", "That dish isn't on this restaurant's menu.");
  const key = and(eq(groupItems.code, code), eq(groupItems.userId, guest.userId), eq(groupItems.dishId, dishId));
  if (quantity === 0) {
    await db.delete(groupItems).where(key);
  } else {
    // The friend's own guardrails, whatever the host's are.
    const verdict = checkDishForUser(dish, guest);
    if (!verdict.safe) throw new TwiggyError(verdict.code, `${dish.name} ${verdict.reasons.join("; and it ")}.`, { dish_id: dish.id });
    await db
      .insert(groupItems)
      .values({ code, userId: guest.userId, dishId, quantity })
      .onConflictDoUpdate({ target: [groupItems.code, groupItems.userId, groupItems.dishId], set: { quantity } });
  }
  return groupForGuest(db, catalog, code, guest, now);
}
