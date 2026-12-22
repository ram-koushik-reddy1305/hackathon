import { commerceRoute } from "@/server/http";
import { ops } from "@/server/operations";

export const GET = commerceRoute<{ id: string }>("get_menu", (ctx, _req, p) =>
  ops.get_menu.run(ctx, ops.get_menu.input.parse({ restaurant_id: p.id })),
);
