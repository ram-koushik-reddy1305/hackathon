import { commerceRoute } from "@/server/http";
import { ops, queryParamsToObject } from "@/server/operations";

/** GET /api/restaurants?query=biryani&max_price=300&max_eta_minutes=30 */
export const GET = commerceRoute("search_restaurants", (ctx, req) =>
  ops.search_restaurants.run(ctx, ops.search_restaurants.input.parse(queryParamsToObject(new URL(req.url).searchParams))),
);
