import { commerceRoute } from "@/server/http";
import { ops } from "@/server/operations";

export const GET = commerceRoute("view_cart", (ctx) => ops.view_cart.run(ctx));
export const DELETE = commerceRoute("clear_cart", (ctx) => ops.clear_cart.run(ctx));
