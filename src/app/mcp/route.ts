import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { getDb } from "@/db/client";
import { registerTwiggyTools, SERVER_INFO, SERVER_INSTRUCTIONS } from "@/mcp/server";
import { resolveToken } from "@/server/tokens";

/**
 * The Twiggy MCP server: Streamable HTTP at /mcp, one bearer token per user.
 * mcp-handler serves the 2026-07-28 protocol and 2025-era clients from the same endpoint.
 */
const handler = createMcpHandler(registerTwiggyTools, {
  serverInfo: SERVER_INFO,
  instructions: SERVER_INSTRUCTIONS,
});

/** Every request must carry "Authorization: Bearer twg_...": a token from POST /api/eval/token or the Connect page. */
const authed = withMcpAuth(
  handler,
  async (_req, bearerToken) => {
    if (!bearerToken) return undefined;
    const userId = await resolveToken(await getDb(), bearerToken);
    if (!userId) return undefined;
    return { token: bearerToken, clientId: "twiggy-personal-token", scopes: ["twiggy"], extra: { userId } };
  },
  { required: true },
);

export { authed as GET, authed as POST, authed as DELETE };
