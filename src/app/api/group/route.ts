import { commerceRoute } from "@/server/http";
import { viewCart } from "@/server/cart";
import { closeGroup } from "@/server/group";
import { ops } from "@/server/operations";

/** Share the cart as a group order (or get the link already shared). */
export const POST = commerceRoute("start_group_order", (ctx) => ops.start_group_order.run(ctx));

/** Stop sharing: the link closes and friends' picks leave the cart. */
export const DELETE = commerceRoute("stop_group_order", async (ctx) => {
  await closeGroup(ctx.db, ctx.userId, ctx.now);
  return viewCart(ctx);
});
