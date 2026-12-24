import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { getDb } from "@/db/client";
import { MCP_APPS_EXTENSION, registerTwiggyTools, SERVER_INFO, SERVER_INSTRUCTIONS } from "@/mcp/server";
import { ACCESS_PREFIX, resolveAccessToken } from "@/server/oauth";
import { resolveToken } from "@/server/tokens";

/**
 * The Twiggy MCP server: Streamable HTTP at /mcp, one bearer token per user.
 * mcp-handler serves the 2026-07-28 protocol and 2025-era clients from the same endpoint.
 */
// mcp-handler passes options it doesn't know (here `extensions`) through to the SDK's McpServer.
const options = { serverInfo: SERVER_INFO, instructions: SERVER_INSTRUCTIONS, extensions: [MCP_APPS_EXTENSION] };
const handler = createMcpHandler(registerTwiggyTools, options);

/**
 * Every request needs a bearer token: a personal token (twg_, from POST /api/eval/token or the
 * Connect page) or an OAuth access token (tgo_) from connecting an app such as Claude or ChatGPT.
 * Without one, the 401 points to this server's OAuth metadata so the app can start that flow.
 */
const authed = withMcpAuth(
  handler,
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
