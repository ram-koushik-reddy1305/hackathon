import { getDb } from "@/db/client";
import { authenticate, errorResponse, readJson } from "@/server/http";
import { profileView, requireProfile, saveProfile } from "@/server/profiles";

export async function GET(req: Request) {
  try {
    const userId = await authenticate(req);
    return Response.json(profileView(await requireProfile(await getDb(), userId)));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Create or update the profile: name, city, area, address line, diet, allergens, budget. */
export async function PUT(req: Request) {
  try {
    const userId = await authenticate(req);
    const profile = await saveProfile(await getDb(), userId, (await readJson(req)) as never);
    return Response.json(profileView(profile));
  } catch (e) {
    return errorResponse(e);
  }
}
