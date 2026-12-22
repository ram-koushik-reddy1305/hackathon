import { getDb } from "@/db/client";
import { errorResponse, readJson } from "@/server/http";
import { createEvalUser } from "@/server/users";

/**
 * Required by the contest's automated tests:
 * POST {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
 * creates a fresh user with that profile and returns {"token": "..."}, usable as the MCP bearer token.
 */
export async function POST(req: Request) {
  try {
    const { token } = await createEvalUser(await getDb(), await readJson(req));
    return Response.json({ token });
  } catch (e) {
    return errorResponse(e);
  }
}
