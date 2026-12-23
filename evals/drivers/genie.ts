/**
 * Drives Genie end to end through the live /api/chat, exactly as the browser
 * does: UI messages in, a UI message stream out, the ₹2,000 approval answered
 * by updating the tool part and sending the conversation back.
 */
import { getToolOrDynamicToolName, isToolUIPart, readUIMessageStream, type UIMessage, type UIMessageChunk } from "ai";
import { dbState, evalToken, isTransient, placedIn, previewIn, sleep, toolEvent } from "../api";
import type { Plan } from "../plan";
import type { ToolEvent, Transcript, Turn, UserMove } from "../transcript";
import { nextMove } from "../user";

/** /api/chat's server-sent events as UI message chunks. */
function chunksOf(body: ReadableStream<Uint8Array>, onError: (message: string) => void): ReadableStream<UIMessageChunk> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return new ReadableStream<UIMessageChunk>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return controller.close();
        buffer += decoder.decode(value, { stream: true });
        let emitted = false;
        let i: number;
        while ((i = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, i).trim();
          buffer = buffer.slice(i + 1);
          if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
          const chunk = JSON.parse(line.slice(6)) as UIMessageChunk;
          if (chunk.type === "error") onError(chunk.errorText);
          controller.enqueue(chunk);
          emitted = true;
        }
        if (emitted) return;
      }
    },
  });
}

interface TurnResult {
  message?: UIMessage;
  error?: string;
  ms: number;
}

async function chat(base: string, token: string, chatId: string, messages: UIMessage[], continuing?: UIMessage): Promise<TurnResult> {
  const started = Date.now();
  try {
    const res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: chatId, messages }),
    });
    if (!res.ok || !res.body) return { error: `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`, ms: Date.now() - started };
    let error: string | undefined;
    let message: UIMessage | undefined;
    for await (const m of readUIMessageStream({ message: continuing, stream: chunksOf(res.body, (e) => (error ??= e)) })) message = m;
    return { message, error, ms: Date.now() - started };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e), ms: Date.now() - started };
  }
}

/** This turn's view of the assistant message: new text, and tool calls not seen in earlier turns. */
function summarize(message: UIMessage | undefined, newFrom: number, seen: Set<string>) {
  let reply = "";
  const tools: ToolEvent[] = [];
  let askUser: Turn["askUser"];
  let approvalId: string | undefined;
  for (const [index, p] of (message?.parts ?? []).entries()) {
    if (p.type === "text" && index >= newFrom) reply += p.text;
    if (!isToolUIPart(p)) continue;
    const name = getToolOrDynamicToolName(p);
    const part = p as unknown as {
      toolCallId: string;
      state: string;
      input: unknown;
      output?: unknown;
      errorText?: string;
      approval?: { id: string; isAutomatic?: boolean; reason?: string };
    };
    const key = `${part.toolCallId}:${part.state}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (name === "ask_user") {
      const i = part.input as { question?: string; options?: string[] } | undefined;
      if (i?.question) askUser = { question: i.question, options: i.options ?? [] };
    } else if (part.state === "output-available") tools.push(toolEvent(name, part.input, part.output));
    else if (part.state === "output-error") tools.push({ name, input: part.input, result: "failed", data: { message: part.errorText } });
    else if (part.state === "output-denied") tools.push({ name, input: part.input, result: "denied", data: { message: part.approval?.reason } });
    else if (part.state === "approval-requested" && !part.approval?.isAutomatic) {
      tools.push({ name, input: part.input, result: "awaiting-approval" });
      approvalId = part.approval!.id;
    }
  }
  return { reply: reply.trim(), tools, askUser, approvalId };
}

/** The user's tap on "Place order" in the approval card, as the browser records it. */
function approve(message: UIMessage, approvalId: string): UIMessage {
  return {
    ...message,
    parts: message.parts.map((p) => {
      const part = p as unknown as { state?: string; approval?: { id: string } };
      return part.approval?.id === approvalId ? ({ ...p, state: "approval-responded", approval: { ...part.approval, approved: true } } as unknown as typeof p) : p;
    }),
  };
}

export async function runGenie(base: string, plan: Plan, trial: number): Promise<Transcript> {
  const token = await evalToken(base, plan.intent.profile);
  const chatId = `eval-${plan.intent.id}-${trial}-${Date.now()}`;
  const t: Transcript = { mode: "genie", intentId: plan.intent.id, trial, turns: [], stopReason: "" };
  const messages: UIMessage[] = [];
  const seen = new Set<string>();
  let move: UserMove = { kind: "say", text: plan.intent.text };

  for (;;) {
    let continuing: UIMessage | undefined;
    if (move.kind === "say") messages.push({ id: `u${t.turns.length}`, role: "user", parts: [{ type: "text", text: move.text }] });
    else {
      continuing = approve(messages.at(-1)!, move.approvalId);
      messages[messages.length - 1] = continuing;
    }
    const newFrom = continuing?.parts.length ?? 0;

    let result = await chat(base, token, chatId, messages, continuing);
    for (const wait of [20_000, 45_000]) {
      if (!result.error || !isTransient(result.error)) break;
      await sleep(wait);
      result = await chat(base, token, chatId, messages, continuing);
    }

    if (result.message) {
      if (continuing) messages[messages.length - 1] = result.message;
      else messages.push(result.message);
    }
    const s = summarize(result.message, newFrom, seen);
    const meta = (result.message?.metadata ?? {}) as { model?: string; usage?: { inputTokens?: number; outputTokens?: number } };
    const db = await dbState(base, token);
    t.turns.push({
      user: move,
      reply: s.reply,
      tools: s.tools,
      askUser: s.askUser,
      preview: previewIn(s.tools),
      approvalId: s.approvalId,
      placedOrderId: placedIn(s.tools),
      ms: result.ms,
      tokensIn: meta.usage?.inputTokens ?? 0,
      tokensOut: meta.usage?.outputTokens ?? 0,
      model: meta.model,
      error: result.error,
      ordersAfter: db.orders,
      cartAfter: db.cart,
    });

    const next = nextMove(plan, t);
    if (next.kind === "stop") {
      t.stopReason = next.reason;
      return t;
    }
    move = next;
  }
}
