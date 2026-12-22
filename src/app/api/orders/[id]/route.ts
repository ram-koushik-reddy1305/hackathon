import { commerceRoute } from "@/server/http";
import { ops } from "@/server/operations";

export const GET = commerceRoute<{ id: string }>("track_order", (ctx, _req, p) =>
  ops.track_order.run(ctx, ops.track_order.input.parse({ order_id: p.id })),
);
