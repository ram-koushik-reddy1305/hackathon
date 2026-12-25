import { createMCPClient } from "@ai-sdk/mcp";
import { createAgentUIStreamResponse, type ToolSet, type UIMessage } from "ai";
import { createGenieAgent, describeUsual } from "@/agent/genie";
import { withoutUnfinishedToolCalls } from "@/agent/history";
import { AllModelsFailed, genieModel, isRetryable, nextQuotaReset } from "@/agent/model";
import { traceRecorder } from "@/agent/trace";
import { formatIst } from "@/domain/hours";
import { authenticate, errorResponse, readJson } from "@/server/http";
import { createContext } from "@/server/context";
import { getUsual } from "@/server/memory";
import { enforce, LIMITS } from "@/server/rate-limit";
import { mintGenieToken } from "@/server/tokens";

export const maxDuration = 60;

/**
 * Genie's chat endpoint. Genie is an ordinary MCP client of our own server:
 * it connects to /mcp with a 10-minute token for the signed-in user and gets
 * exactly the tools any other assistant gets. No shortcuts into the database.
 */
export async function POST(req: Request) {
  let mcp: Awaited<ReturnType<typeof createMCPClient>> | null = null;
  try {
    const userId = await authenticate(req);
    const ctx = await createContext(userId); // fails with PROFILE_REQUIRED if there's no profile yet
    await enforce(ctx.db, `chat:${userId}`, LIMITS.chat, "You're sending messages faster than Genie can answer them.");
    const remembered = await getUsual(ctx);
    const { messages } = (await readJson(req)) as { messages: UIMessage[] };

    mcp = await createMCPClient({
      transport: {
        type: "http",
        url: new URL("/mcp", req.url).toString(),
        headers: { Authorization: `Bearer ${mintGenieToken(userId)}` },
        redirect: "error",
      },
    });
    const client = mcp;
    const model = genieModel();
    const started = Date.now();
    const trace = traceRecorder(started, () => model.lastModelId());
    const agent = createGenieAgent({
      model,
      mcpTools: (await client.tools()) as ToolSet,
      context: {
        name: ctx.profile.displayName,
        profile: ctx.profile,
        now: ctx.now,
        memory: { usual: describeUsual(remembered.usual), notes: remembered.preferences.map((p) => p.note) },
      },
      onEnd: async () => {
        await client.close();
      },
    });
    return await createAgentUIStreamResponse({
      agent,
      uiMessages: withoutUnfinishedToolCalls(messages),
      // End the turn cleanly before the platform's 60 s limit cuts the stream.
      timeout: { totalMs: 50_000, toolMs: 15_000 },
      sendReasoning: false,
      // Which model answered, how long the turn took and what it used (read by the evals), and the
      // trace the chat shows under the reply, sent after each step. Keyed by when this request started,
      // so a turn continued after an approval card keeps both requests' steps.
      messageMetadata: ({ part }) => {
        const run = trace(part);
        if (!run) return undefined;
        const traced = { trace: { [String(started)]: run } };
        return part.type === "finish" ? { model: model.lastModelId(), ms: Date.now() - started, usage: part.totalUsage, ...traced } : traced;
      },
      // The default is "An error occurred." Say whether trying again will help, without exposing internals.
      onError: (error) => {
        console.error("[genie] turn failed:", error instanceof Error ? error.message : error);
        if (error instanceof AllModelsFailed && error.outOfDailyQuota) {
          return (
            `Genie has used up today's free AI quota. It resets at ${formatIst(nextQuotaReset())} IST. ` +
            "Assistants you connect to Twiggy (see Connect) can still search and order."
          );
        }
        return isRetryable(error)
          ? "Genie's AI service is busy right now. Please try again in a moment."
          : "Genie ran into a problem answering that. Please try again.";
      },
    });
  } catch (e) {
    await mcp?.close().catch(() => {});
    return errorResponse(e);
  }
}
