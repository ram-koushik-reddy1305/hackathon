import { commerceRoute, readJson } from "@/server/http";
import { ops, queryParamsToObject } from "@/server/operations";

export const GET = commerceRoute("list_orders", (ctx, req) =>
  ops.list_orders.run(ctx, ops.list_orders.input.parse(queryParamsToObject(new URL(req.url).searchParams))),
);

/** Step 2 of checkout: POST {"confirmation_id": "cnf_...", "acknowledge": ["OVER_BUDGET"]} */
export const POST = commerceRoute("place_order", async (ctx, req) =>
  ops.place_order.run(ctx, ops.place_order.input.parse(await readJson(req))),
);
