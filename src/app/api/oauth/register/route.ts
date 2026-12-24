import { getDb } from "@/db/client";
import { CORS_HEADERS, OAuthFailure, registerClient } from "@/server/oauth";

/** RFC 7591 dynamic client registration: how Claude, ChatGPT and other MCP clients introduce themselves. */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_client_metadata", error_description: "Send the client metadata as JSON." }, { status: 400, headers: CORS_HEADERS });
  }
  try {
    return Response.json(await registerClient(await getDb(), body), { status: 201, headers: { ...CORS_HEADERS, "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof OAuthFailure) return Response.json(e.toJSON(), { status: e.status, headers: CORS_HEADERS });
    throw e;
  }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
