import { getDb } from "@/db/client";
import { TwiggyError } from "@/domain/errors";
import { sessionUserId } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { disconnectApp } from "@/server/oauth";

/** Disconnect an app: its tokens stop working at once. Signed-in session only. */
export async function DELETE(req: Request, ctx: RouteContext<"/api/oauth/apps/[id]">) {
  try {
    const userId = await sessionUserId(req.headers);
    if (!userId) throw new TwiggyError("UNAUTHENTICATED", "Sign in to manage your connected apps.");
    const { id } = await ctx.params;
    if (!(await disconnectApp(await getDb(), userId, id))) throw new TwiggyError("NOT_FOUND", "No such connected app.");
    return Response.json({ disconnected: id });
  } catch (e) {
    return errorResponse(e);
  }
}
