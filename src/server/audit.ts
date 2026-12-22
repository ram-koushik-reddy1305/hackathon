import type { Db } from "@/db/client";
import { toolCalls } from "@/db/schema";
import { isTwiggyError } from "@/domain/errors";

export type CallSource = "mcp" | "rest" | "genie";

/**
 * Run one named operation and record it (tool, input, ok/error code, latency).
 * The log feeds Genie's trace view and lets the evals verify, from the server's
 * own records, which tools an agent called and in what order.
 */
export async function recordCall<T>(
  db: Db,
  meta: { userId: string; source: CallSource; tool: string; input: unknown },
  fn: () => Promise<T>,
): Promise<T> {
  const started = Date.now();
  let ok = false;
  let errorCode: string | null = null;
  try {
    const result = await fn();
    ok = true;
    return result;
  } catch (e) {
    errorCode = isTwiggyError(e) ? e.code : "INTERNAL";
    throw e;
  } finally {
    const row = {
      userId: meta.userId,
      source: meta.source,
      tool: meta.tool,
      input: (meta.input ?? null) as object | null,
      ok,
      errorCode,
      latencyMs: Date.now() - started,
    };
    // Logging must never break the actual request.
    await db
      .insert(toolCalls)
      .values(row)
      .catch((err) => console.error("audit log write failed", err));
  }
}
