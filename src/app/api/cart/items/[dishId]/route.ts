import { commerceRoute, readJson } from "@/server/http";
import { ops } from "@/server/operations";

/** PATCH {"quantity": 2}; quantity 0 removes the dish. */
export const PATCH = commerceRoute<{ dishId: string }>("update_cart_item", async (ctx, req, p) => {
  const body = (await readJson(req)) as Record<string, unknown>;
  return ops.update_cart_item.run(ctx, ops.update_cart_item.input.parse({ ...body, dish_id: p.dishId }));
});

export const DELETE = commerceRoute<{ dishId: string }>("update_cart_item", (ctx, _req, p) =>
  ops.update_cart_item.run(ctx, ops.update_cart_item.input.parse({ dish_id: p.dishId, quantity: 0 })),
);
