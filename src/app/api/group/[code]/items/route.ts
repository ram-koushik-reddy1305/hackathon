import { z } from "zod";
import { getDb } from "@/db/client";
import { TwiggyError } from "@/domain/errors";
import { recordCall } from "@/server/audit";
import { sessionUserId } from "@/server/auth";
import { getCatalog } from "@/server/catalog";
import { setGuestItem } from "@/server/group";
import { errorResponse, readJson } from "@/server/http";
import { getProfile } from "@/server/profiles";

const Input = z.object({ dish_id: z.string().trim().min(2).max(20), quantity: z.number().int().min(0).max(20) });

/** A friend sets how many of a dish they want in the group order (0 removes it). */
export async function POST(req: Request, ctx: RouteContext<"/api/group/[code]/items">) {
  try {
    const userId = await sessionUserId(req.headers);
    if (!userId) throw new TwiggyError("UNAUTHENTICATED", "Log in to join the group order.");
    const db = await getDb();
    const profile = await getProfile(db, userId);
    if (!profile) throw new TwiggyError("PROFILE_REQUIRED", "Set up your profile first, so your dishes are checked against your diet and allergies.");
    const { code } = await ctx.params;
    const input = Input.parse(await readJson(req));
    const catalog = await getCatalog(db);
    const result = await recordCall(db, { userId, source: "rest", tool: "group_add", input: { code, ...input } }, () =>
      setGuestItem(db, catalog, code, profile, input.dish_id, input.quantity, new Date()),
    );
    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
