import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { orders, preferences } from "@/db/schema";
import { TwiggyError } from "@/domain/errors";
import { availability } from "@/domain/hours";
import { sanitizeUntrustedText } from "@/domain/injection";
import { checkDishForUser } from "@/domain/safety";
import { describeAvailability } from "@/domain/search";
import type { Ctx } from "./context";

/**
 * G2, preference memory. Two kinds:
 * - "your usual": worked out from order history, never stored separately, so
 *   it can't drift from what the user really ordered;
 * - notes: tastes and habits the user asked an assistant to remember.
 *
 * Notes are advice for the assistant, not rules. Safety lives in the profile,
 * which the server enforces, so notes about diet or allergies are refused
 * rather than stored somewhere the server would ignore them.
 */

export const MAX_NOTES = 20;
const SAFETY_WORDS = /\b(allerg\w*|intoleran\w*|anaphyla\w*|vegetarian|vegan|jain|eggetarian|non[- ]?veg\w*|halal|kosher|celiac|coeliac)\b/i;
/**
 * Avoiding an allergen is a profile matter too, even without the word "allergic": "avoid gluten",
 * "no eggs for me", "cannot eat shellfish", "dairy-free" (found by testing). A note can't enforce
 * anything, so the user would wrongly think it was handled.
 */
const AVOIDING = /\b(no|avoid\w*|without|skip|can'?t eat|cannot eat|don'?t eat|do not eat|not eat)\b/i;
const ALLERGEN_WORDS = /\b(peanuts?|groundnuts?|nuts?|tree ?nuts?|cashews?|almonds?|walnuts?|pistachios?|dairy|milk|lactose|gluten|wheat|soy|soya|eggs?|shell ?fish|prawns?|shrimps?|crabs?|lobsters?|sesame)\b/i;
const FREE_FROM = /\b(gluten|dairy|nut|peanut|egg|soy|lactose|wheat)[- ]free\b/i;
const isProfileMatter = (note: string) => SAFETY_WORDS.test(note) || FREE_FROM.test(note) || (AVOIDING.test(note) && ALLERGEN_WORDS.test(note));

export async function listPreferences(db: Db, userId: string) {
  const rows = await db.select().from(preferences).where(eq(preferences.userId, userId)).orderBy(asc(preferences.createdAt));
  return rows.map((r) => ({ id: r.id, note: r.note, saved_at: r.createdAt.toISOString() }));
}

export async function rememberPreference(ctx: Ctx, raw: string) {
  const note = raw.replace(/\s+/g, " ").trim();
  if (isProfileMatter(note)) {
    throw new TwiggyError("USE_PROFILE", "Diet and allergies can't be saved as notes; they belong in the profile, where every order is checked against them.");
  }
  // Notes go back into assistants' prompts later, so they get the same check as restaurant text.
  if (sanitizeUntrustedText(note).flagged) {
    throw new TwiggyError("VALIDATION_ERROR", "That reads like an instruction, not a taste or habit, so it wasn't saved.");
  }
  const existing = await listPreferences(ctx.db, ctx.userId);
  const same = existing.find((p) => p.note.toLowerCase() === note.toLowerCase());
  if (same) return same;
  if (existing.length >= MAX_NOTES) {
    throw new TwiggyError("VALIDATION_ERROR", `Up to ${MAX_NOTES} notes are kept. Forget one first.`);
  }
  const id = `prf_${randomBytes(9).toString("base64url")}`;
  const [row] = await ctx.db.insert(preferences).values({ id, userId: ctx.userId, note }).returning();
  return { id, note, saved_at: row.createdAt.toISOString() };
}

export async function forgetPreference(ctx: Ctx, id: string) {
  const gone = await ctx.db
    .delete(preferences)
    .where(and(eq(preferences.id, id), eq(preferences.userId, ctx.userId)))
    .returning({ id: preferences.id });
  if (!gone.length) throw new TwiggyError("NOT_FOUND", "No saved note with that id.");
  return { forgotten: id };
}

/** The order the user places most often (ties go to the most recent), re-checked against today's profile and menu. */
export async function getUsual(ctx: Ctx) {
  const rows = await ctx.db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, ctx.userId), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt))
    .limit(50);
  const groups = new Map<string, { row: (typeof rows)[number]; count: number }>();
  for (const row of rows) {
    const key = `${row.restaurantId}|${row.lines.map((l) => `${l.dishId}x${l.quantity}`).sort().join(",")}`;
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { row, count: 1 }); // rows are newest first, so the kept row is the latest
  }
  const best = [...groups.values()].sort((a, b) => b.count - a.count || b.row.placedAt.getTime() - a.row.placedAt.getTime())[0];
  const notes = await listPreferences(ctx.db, ctx.userId);
  if (!best) return { usual: null, preferences: notes, next_step: "No past orders yet, so there's no usual." };

  const r = ctx.catalog.restaurantById.get(best.row.restaurantId);
  const lines = best.row.lines.map((l) => {
    const d = ctx.catalog.dishById.get(l.dishId);
    const verdict = d ? checkDishForUser(d, ctx.profile) : { safe: false as const, reasons: ["no longer on the menu"] };
    return {
      dish_id: l.dishId,
      name: d?.name ?? l.name,
      quantity: l.quantity,
      price: d?.price ?? l.price,
      safe_for_you: verdict.safe,
      ...(verdict.safe ? {} : { blocked_reasons: verdict.reasons }),
    };
  });
  return {
    usual: {
      restaurant: { id: best.row.restaurantId, name: r?.name ?? best.row.restaurantId, availability: r ? describeAvailability(availability(r, ctx.now)) : null },
      lines,
      times_ordered: best.count,
      last_ordered_at: best.row.placedAt.toISOString(),
    },
    preferences: notes,
    next_step: "To reorder, add these dish ids with add_to_cart (anything unsafe or unavailable is refused), then preview_order and ask the user to confirm.",
  };
}
