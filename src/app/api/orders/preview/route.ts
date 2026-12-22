import { commerceRoute } from "@/server/http";
import { ops } from "@/server/operations";

/** Step 1 of checkout: returns a preview and a confirmation_id. Nothing is ordered yet. */
export const POST = commerceRoute("preview_order", (ctx) => ops.preview_order.run(ctx));
