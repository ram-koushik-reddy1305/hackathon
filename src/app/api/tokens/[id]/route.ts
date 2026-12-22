import { getDb } from "@/db/client";
import { TwiggyError } from "@/domain/errors";
import { authenticate, errorResponse } from "@/server/http";
import { revokeToken } from "@/server/tokens";

export async function DELETE(req: Request, ctx: RouteContext<"/api/tokens/[id]">) {
  try {
    const userId = await authenticate(req);
    const { id } = await ctx.params;
    if (!(await revokeToken(await getDb(), userId, id))) throw new TwiggyError("NOT_FOUND", "No such token.");
    return Response.json({ revoked: id });
  } catch (e) {
    return errorResponse(e);
  }
}
