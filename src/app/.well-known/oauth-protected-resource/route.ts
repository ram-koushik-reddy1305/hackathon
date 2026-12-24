import { CORS_HEADERS, protectedResourceMetadata } from "@/server/oauth";
import { originOf } from "@/server/origin";

/** RFC 9728: which server issues tokens for /mcp. Linked from every 401 that /mcp sends. */
export function GET(req: Request) {
  return Response.json(protectedResourceMetadata(originOf(req)), { headers: { ...CORS_HEADERS, "cache-control": "public, max-age=3600" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
