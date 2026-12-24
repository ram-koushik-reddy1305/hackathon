import { getPublicOrigin } from "mcp-handler";

/**
 * This site's public origin, as the visitor reached it. OAuth issuers and
 * resource URLs must match the URL clients used, behind Vercel's proxy too.
 */
export function originOf(req: Request): string {
  return getPublicOrigin(req);
}

/** The same, for server components, which see headers but no Request. */
export function originFromHeaders(h: Headers): string {
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000").split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? "http" : "https")).split(",")[0].trim();
  return `${proto}://${host}`;
}
