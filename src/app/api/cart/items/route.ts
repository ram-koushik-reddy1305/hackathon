import { commerceRoute, readJson } from "@/server/http";
import { ops } from "@/server/operations";

/** POST {"dish_id": "D0001", "quantity": 2, "replace_cart": false} */
export const POST = commerceRoute("add_to_cart", async (ctx, req) =>
  ops.add_to_cart.run(ctx, ops.add_to_cart.input.parse(await readJson(req))),
);
