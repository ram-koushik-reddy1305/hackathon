import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { getDb } from "@/db/client";
import { MCP_APPS_EXTENSION, registerTwiggyTools, SERVER_INFO, SERVER_INSTRUCTIONS } from "@/mcp/server";
import { ACCESS_PREFIX, resolveAccessToken } from "@/server/oauth";
import { check, LIMITS } from "@/server/rate-limit";
import { resolveToken } from "@/server/tokens";

/**
 * The Twiggy MCP server: Streamable HTTP at /mcp, one bearer token per user.
 * mcp-handler serves the 2026-07-28 protocol and 2025-era clients from the same endpoint.
 */
// mcp-handler passes options it doesn't know (here `extensions`) through to the SDK's McpServer.
const options = { serverInfo: SERVER_INFO, instructions: SERVER_INSTRUCTIONS, extensions: [MCP_APPS_EXTENSION] };
const handler = createMcpHandler(registerTwiggyTools, options);

/**
 * A per-user limit, checked once the token is known (withMcpAuth puts it on req.auth).
 * Generous: it stops a runaway loop, not an agent at work.
 */
async function limited(req: Request): Promise<Response> {
  const userId = (req as Request & { auth?: { extra?: { userId?: unknown } } }).auth?.extra?.userId;
  if (typeof userId === "string") {
    const v = await check(await getDb(), `mcp:${userId}`, LIMITS.mcp);
    if (v && !v.allowed) {
      return Response.json(
        { jsonrpc: "2.0", id: null, error: { code: -32000, message: `Too many requests. Try again in ${v.retryAfterS} seconds.` } },
        { status: 429, headers: { "retry-after": String(v.retryAfterS) } },
      );
    }
  }
  return handler(req);
}

/**
 * Every request needs a bearer token: a personal token (twg_, from POST /api/eval/token or the
 * Connect page) or an OAuth access token (tgo_) from connecting an app such as Claude or ChatGPT.
 * Without one, the 401 points to this server's OAuth metadata so the app can start that flow.
 */
const authed = withMcpAuth(
  limited,
  async (_req, bearerToken) => {
    if (!bearerToken) return undefined;
    const db = await getDb();
    const oauth = bearerToken.startsWith(ACCESS_PREFIX);
    const userId = oauth ? await resolveAccessToken(db, bearerToken) : await resolveToken(db, bearerToken);
    if (!userId) return undefined;
    return { token: bearerToken, clientId: oauth ? "twiggy-oauth" : "twiggy-personal-token", scopes: ["twiggy"], extra: { userId } };
  },
  { required: true, resourceMetadataPath: "/.well-known/oauth-protected-resource/mcp" },
);

export { authed as GET, authed as POST, authed as DELETE };
