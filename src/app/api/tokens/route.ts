import { z } from "zod";
import { getDb } from "@/db/client";
import { authenticate, errorResponse, readJson } from "@/server/http";
import { createToken, listTokens } from "@/server/tokens";

export async function GET(req: Request) {
  try {
    const userId = await authenticate(req);
    return Response.json({ tokens: await listTokens(await getDb(), userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Create a personal access token for an MCP client. The token is shown once. */
export async function POST(req: Request) {
  try {
    const userId = await authenticate(req);
    const { name } = z.object({ name: z.string().trim().min(1).max(60).default("MCP client") }).parse(await readJson(req));
    return Response.json(await createToken(await getDb(), userId, name), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
