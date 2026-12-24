import { getDb } from "@/db/client";
import { TwiggyError } from "@/domain/errors";
import { sessionUserId } from "@/server/auth";
import { getCatalog } from "@/server/catalog";
import { groupForGuest } from "@/server/group";
import { errorResponse } from "@/server/http";
import { getProfile } from "@/server/profiles";

/** A friend's view of a group order: the host, the menu marked for them, and everyone's picks. */
export async function GET(req: Request, ctx: RouteContext<"/api/group/[code]">) {
  try {
    const userId = await sessionUserId(req.headers);
    if (!userId) throw new TwiggyError("UNAUTHENTICATED", "Log in to join the group order.");
    const db = await getDb();
    const profile = await getProfile(db, userId);
    if (!profile) throw new TwiggyError("PROFILE_REQUIRED", "Set up your profile first, so your dishes are checked against your diet and allergies.");
    const { code } = await ctx.params;
    return Response.json(await groupForGuest(db, await getCatalog(db), code, profile, new Date()));
  } catch (e) {
    return errorResponse(e);
  }
}
