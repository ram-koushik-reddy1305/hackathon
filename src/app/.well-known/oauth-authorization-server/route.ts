import { authorizationServerMetadata, CORS_HEADERS } from "@/server/oauth";
import { originOf } from "@/server/origin";

/** RFC 8414: where to register, send the user to log in, and trade codes for tokens. */
export function GET(req: Request) {
  return Response.json(authorizationServerMetadata(originOf(req)), { headers: { ...CORS_HEADERS, "cache-control": "public, max-age=3600" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
