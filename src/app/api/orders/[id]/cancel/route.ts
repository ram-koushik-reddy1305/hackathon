import { commerceRoute, readJson } from "@/server/http";
import { ops } from "@/server/operations";

export const POST = commerceRoute<{ id: string }>("cancel_order", async (ctx, req, p) => {
  const body = req.headers.get("content-length") === "0" ? {} : ((await readJson(req).catch(() => ({}))) as Record<string, unknown>);
  return ops.cancel_order.run(ctx, ops.cancel_order.input.parse({ ...body, order_id: p.id }));
});
