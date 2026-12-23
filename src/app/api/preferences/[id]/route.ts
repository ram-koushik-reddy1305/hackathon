import { commerceRoute } from "@/server/http";
import { ops } from "@/server/operations";

export const DELETE = commerceRoute<{ id: string }>("forget_preference", (ctx, _req, p) =>
  ops.forget_preference.run(ctx, ops.forget_preference.input.parse({ preference_id: p.id })),
);
