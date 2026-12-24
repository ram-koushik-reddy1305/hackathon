import { z } from "zod";
import { normalizeAllergies } from "@/domain/allergens";
import { TwiggyError } from "@/domain/errors";
import { menuFor, searchRestaurants } from "@/domain/search";
import { suggestDishes } from "@/domain/suggest";
import { addToCart, clearCart, loadCart, updateCartItem, viewCart } from "./cart";
import { placeOrder, previewOrder } from "./checkout";
import type { Ctx } from "./context";
import { siteUrl } from "./auth";
import { startGroup } from "./group";
import { forgetPreference, getUsual, rememberPreference } from "./memory";
import { cancelOrder, listOrders, trackOrder } from "./orders";
import { profileView } from "./profiles";
import { currentWeather } from "./weather";

/**
 * Every commerce operation, defined once: an input schema plus a function.
 * The REST API and the MCP server both call these, so they can't drift apart.
 * Inputs use snake_case because that's what agents see.
 */

const dishId = z.string().trim().regex(/^D\d{4}$/, "Dish ids look like D0001.");
const restaurantId = z.string().trim().regex(/^R\d{3}$/, "Restaurant ids look like R001.");
const orderId = z.string().trim().min(4).max(40);

export const SearchInput = z.object({
  query: z.string().trim().max(200).optional().describe("Free text: dish, cuisine or restaurant name, e.g. 'paneer biryani'. Constraints like 'under 300' or 'no dairy' are understood too."),
  city: z.string().trim().max(40).optional().describe("Defaults to the user's city."),
  cuisine: z.string().trim().max(40).optional().describe("One of: Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian, Street Food."),
  veg_only: z.boolean().optional(),
  jain_only: z.boolean().optional(),
  exclude_allergens: z.array(z.string().max(40)).max(10).optional().describe("Extra allergens to avoid for this request only, e.g. ['dairy']."),
  max_price: z.number().int().positive().optional().describe("Maximum price per dish in rupees."),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().optional().describe("Maximum delivery time (prep + travel) in minutes."),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  open_now: z.boolean().optional().describe("Only restaurants open right now (not scheduled for later)."),
  include_closed: z.boolean().optional().describe("Also list restaurants that are closed today (they can't take orders)."),
  sort: z.enum(["relevance", "rating", "eta", "price"]).optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export const ops = {
  search_restaurants: {
    input: SearchInput,
    run: (ctx: Ctx, i: z.infer<typeof SearchInput>) =>
      searchRestaurants(
        ctx.catalog,
        ctx.profile,
        {
          query: i.query,
          city: i.city,
          cuisine: i.cuisine,
          vegOnly: i.veg_only,
          jainOnly: i.jain_only,
          excludeAllergens: i.exclude_allergens ? normalizeAllergies(i.exclude_allergens).allergens : undefined,
          maxPrice: i.max_price,
          minRating: i.min_rating,
          maxEtaMinutes: i.max_eta_minutes,
          minSpice: i.min_spice,
          maxSpice: i.max_spice,
          openNow: i.open_now,
          includeClosed: i.include_closed,
          sort: i.sort,
          limit: i.limit,
        },
        ctx.now,
      ),
  },
  get_menu: {
    input: z.object({ restaurant_id: restaurantId }),
    run: async (ctx: Ctx, i: { restaurant_id: string }) => {
      const menu = menuFor(ctx.catalog, i.restaurant_id, ctx.profile, ctx.now);
      if (!menu) throw new TwiggyError("NOT_FOUND", `No restaurant with id ${i.restaurant_id}.`);
      return menu;
    },
  },
  add_to_cart: {
    input: z.object({
      dish_id: dishId,
      quantity: z.number().int().min(1).max(20).default(1),
      replace_cart: z.boolean().default(false).describe("Set true only after the user agreed to drop the current cart from another restaurant."),
    }),
    run: (ctx: Ctx, i: { dish_id: string; quantity: number; replace_cart: boolean }) =>
      addToCart(ctx, { dishId: i.dish_id, quantity: i.quantity, replaceCart: i.replace_cart }),
  },
  update_cart_item: {
    input: z.object({ dish_id: dishId, quantity: z.number().int().min(0).max(20).describe("New quantity; 0 removes the dish.") }),
    run: (ctx: Ctx, i: { dish_id: string; quantity: number }) => updateCartItem(ctx, { dishId: i.dish_id, quantity: i.quantity }),
  },
  view_cart: {
    input: z.object({}),
    run: (ctx: Ctx) => viewCart(ctx),
  },
  clear_cart: {
    input: z.object({}),
    run: async (ctx: Ctx) => {
      await clearCart(ctx);
      return viewCart(ctx);
    },
  },
  preview_order: {
    input: z.object({}),
    run: (ctx: Ctx) => previewOrder(ctx),
  },
  place_order: {
    input: z.object({
      confirmation_id: z.string().trim().min(1).describe("The confirmation_id from preview_order. Required."),
      acknowledge: z
        .array(z.enum(["OVER_BUDGET", "HIGH_VALUE"]))
        .default([])
        .describe("Warnings from the preview that the user explicitly accepted."),
      reconfirm_code: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .optional()
        .describe(
          "Only for orders above ₹2,000: the reconfirm_code from place_order's RECONFIRM_REQUIRED reply. Send it only after the user confirmed a second time.",
        ),
    }),
    run: (ctx: Ctx, i: { confirmation_id: string; acknowledge: string[]; reconfirm_code?: string }) =>
      placeOrder(ctx, { confirmationId: i.confirmation_id, acknowledge: i.acknowledge, reconfirmCode: i.reconfirm_code }),
  },
  track_order: {
    input: z.object({ order_id: orderId }),
    run: (ctx: Ctx, i: { order_id: string }) => trackOrder(ctx, i.order_id),
  },
  cancel_order: {
    input: z.object({ order_id: orderId, reason: z.string().trim().max(200).optional() }),
    run: (ctx: Ctx, i: { order_id: string; reason?: string }) => cancelOrder(ctx, i.order_id, i.reason),
  },
  list_orders: {
    input: z.object({ limit: z.number().int().min(1).max(50).default(10) }),
    run: async (ctx: Ctx, i: { limit: number }) => ({ orders: await listOrders(ctx, i.limit) }),
  },
  get_profile: {
    input: z.object({}),
    run: async (ctx: Ctx) => profileView(ctx.profile),
  },
  start_group_order: {
    input: z.object({}),
    run: async (ctx: Ctx) => {
      const { restaurant } = await loadCart(ctx);
      const g = await startGroup(ctx, restaurant?.id ?? null);
      return { ...g, link: `${siteUrl()}${g.link}` };
    },
  },
  get_usual: {
    input: z.object({}),
    run: (ctx: Ctx) => getUsual(ctx),
  },
  suggest_dishes: {
    input: z.object({
      limit: z.number().int().min(1).max(6).default(4).describe("How many suggestions, 1-6."),
    }),
    run: async (ctx: Ctx, i: { limit: number }) => {
      const weather = await currentWeather(ctx.profile.address);
      const { meal, suggestions } = suggestDishes(ctx.catalog, ctx.profile, ctx.now, weather, i.limit);
      return {
        city: ctx.profile.city,
        local_time: new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(ctx.now),
        meal: meal.replace("_", " "),
        weather: weather ? { summary: weather.summary, kind: weather.kind } : null,
        suggestions,
        next_step: suggestions.length
          ? "Offer two or three of these with their reason, as one question with the dishes as options. Add nothing to the cart until the user picks."
          : "Nothing suitable is open now or within two hours. Say so, and offer to search for something specific.",
      };
    },
  },
  remember_preference: {
    input: z.object({
      note: z.string().trim().min(3).max(200).describe("A lasting taste or habit in the user's words, e.g. 'likes it extra spicy' or 'orders lunch around 1 pm'."),
    }),
    run: (ctx: Ctx, i: { note: string }) => rememberPreference(ctx, i.note),
  },
  forget_preference: {
    input: z.object({ preference_id: z.string().trim().min(4).max(40) }),
    run: (ctx: Ctx, i: { preference_id: string }) => forgetPreference(ctx, i.preference_id),
  },
} as const;

export type OpName = keyof typeof ops;

/** Turn URL query parameters into typed values for the schemas above ("true" -> true, "300" -> 300). */
export function queryParamsToObject(params: URLSearchParams): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of params) {
    let value: unknown = raw;
    if (raw === "true" || raw === "false") value = raw === "true";
    else if (raw !== "" && !Number.isNaN(Number(raw)) && !/^(query|city|cuisine)$/.test(key)) value = Number(raw);
    if (key === "exclude_allergens") value = raw.split(",").map((s) => s.trim()).filter(Boolean);
    out[key] = value;
  }
  return out;
}
