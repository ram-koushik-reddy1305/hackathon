import { getDb } from "@/db/client";
import { CORS_HEADERS, exchangeToken, OAuthFailure } from "@/server/oauth";
import { originOf } from "@/server/origin";

/** HTTP Basic client credentials, for confidential clients that use client_secret_basic. */
function basicAuth(req: Request): { id: string; secret: string } | null {
  const h = req.headers.get("authorization");
  if (!h?.toLowerCase().startsWith("basic ")) return null;
  const decoded = Buffer.from(h.slice(6).trim(), "base64").toString("utf8");
  const i = decoded.indexOf(":");
  if (i < 0) return null;
  return { id: decodeURIComponent(decoded.slice(0, i)), secret: decodeURIComponent(decoded.slice(i + 1)) };
}

/** The OAuth token endpoint: codes (with PKCE) and refresh tokens in, tokens out. */
export async function POST(req: Request) {
  const headers = { ...CORS_HEADERS, "cache-control": "no-store", pragma: "no-cache" };
  const type = req.headers.get("content-type") ?? "";
  let form: URLSearchParams;
  if (type.includes("application/x-www-form-urlencoded")) form = new URLSearchParams(await req.text());
  else if (type.includes("application/json")) form = new URLSearchParams(Object.entries((await req.json()) as Record<string, string>));
  else return Response.json({ error: "invalid_request", error_description: "Send the token request as a form." }, { status: 400, headers });
  try {
    return Response.json(await exchangeToken(await getDb(), form, basicAuth(req), originOf(req)), { headers });
  } catch (e) {
    if (e instanceof OAuthFailure) return Response.json(e.toJSON(), { status: e.status, headers });
    throw e;
  }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
