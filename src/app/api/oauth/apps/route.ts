import { getDb } from "@/db/client";
import { TwiggyError } from "@/domain/errors";
import { sessionUserId } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { listConnectedApps } from "@/server/oauth";

/** The apps connected to this account over OAuth. Signed-in session only: a connected app can't list its peers. */
export async function GET(req: Request) {
  try {
    const userId = await sessionUserId(req.headers);
    if (!userId) throw new TwiggyError("UNAUTHENTICATED", "Sign in to see your connected apps.");
    return Response.json({ apps: await listConnectedApps(await getDb(), userId) });
  } catch (e) {
    return errorResponse(e);
  }
}
