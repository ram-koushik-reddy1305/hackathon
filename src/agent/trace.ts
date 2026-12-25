import type { TextStreamPart, ToolSet } from "ai";

/**
 * Genie's trace: what each step of a turn did and how long it took, sent with the reply as message
 * metadata so the chat can show it under the message. Built from the stream the AI SDK already
 * produces (its per-step performance numbers and the tool calls and results), so it costs no extra
 * calls and holds no inputs or outputs: only names, times, token counts and refusal codes.
 */

export interface TraceTool {
  name: string;
  /** Milliseconds from the start of the request. */
  at: number;
  /** How long the tool ran, as the AI SDK measured it; null if it never ran (a question card, an approval). */
  ms: number | null;
  /** ok, refused (a Twiggy rule said no, with its code), failed, or waiting (for the user). */
  status: "ok" | "refused" | "failed" | "waiting";
  code?: string;
}

export interface TraceStep {
  /** Milliseconds from the start of the request. */
  at: number;
  ms: number;
  /** Time waiting for the model, and until its first output. */
  modelMs: number;
  firstOutputMs: number | null;
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  tools: TraceTool[];
}

/** One request to /api/chat. A turn has two when the user answers an approval card in the middle. */
export interface TraceRun {
  startedAt: string;
  ms: number;
  steps: TraceStep[];
}

/** Twiggy writes a refusal as "CODE: message" in an MCP error result. */
function refusalCode(output: unknown): string | undefined {
  const out = output as { isError?: boolean; content?: Array<{ text?: string }> } | undefined;
  if (!out?.isError) return undefined;
  const text = out.content?.map((c) => c.text ?? "").join("\n") ?? "";
  return /^([A-Z_]+): /m.exec(text)?.[1];
}

/**
 * Feed it every part of the stream. It returns the run so far after each step and at the end, which
 * the chat route sends as metadata; otherwise undefined.
 */
export function traceRecorder(startedAtMs: number, currentModel: () => string | null, now: () => number = Date.now) {
  const steps: TraceStep[] = [];
  let tools: TraceTool[] = [];
  let stepAt = 0;
  const since = () => now() - startedAtMs;
  const snapshot = (): TraceRun => ({ startedAt: new Date(startedAtMs).toISOString(), ms: since(), steps: structuredClone(steps) });
  const ids = new Map<string, TraceTool>();

  return (part: TextStreamPart<ToolSet>): TraceRun | undefined => {
    switch (part.type) {
      case "start-step":
        stepAt = since();
        tools = [];
        return undefined;
      case "tool-call": {
        const t: TraceTool = { name: part.toolName, at: since(), ms: null, status: "waiting" };
        ids.set(part.toolCallId, t);
        tools.push(t);
        return undefined;
      }
      case "tool-result": {
        const t = ids.get(part.toolCallId);
        if (t) {
          const code = refusalCode(part.output);
          const isError = (part.output as { isError?: boolean } | undefined)?.isError;
          t.status = code || isError ? "refused" : "ok";
          if (code) t.code = code;
        }
        return undefined;
      }
      case "tool-error": {
        const t = ids.get(part.toolCallId);
        if (t) t.status = "failed";
        return undefined;
      }
      case "finish-step": {
        const perf = part.performance;
        for (const [id, ms] of Object.entries(perf?.toolExecutionMs ?? {})) {
          const t = ids.get(id);
          if (t) t.ms = Math.round(ms);
        }
        steps.push({
          at: stepAt,
          ms: Math.round(perf?.stepTimeMs ?? since() - stepAt),
          modelMs: Math.round(perf?.responseTimeMs ?? 0),
          firstOutputMs: perf?.timeToFirstOutputMs == null ? null : Math.round(perf.timeToFirstOutputMs),
          model: currentModel(),
          tokensIn: part.usage?.inputTokens ?? 0,
          tokensOut: part.usage?.outputTokens ?? 0,
          tools,
        });
        tools = [];
        return snapshot();
      }
      case "finish":
        return snapshot();
      default:
        return undefined;
    }
  };
}
