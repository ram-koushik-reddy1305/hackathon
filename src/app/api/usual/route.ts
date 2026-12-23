import { commerceRoute } from "@/server/http";
import { ops } from "@/server/operations";

/** The user's usual order and remembered tastes (same as the get_usual MCP tool). */
export const GET = commerceRoute("get_usual", (ctx) => ops.get_usual.run(ctx));
