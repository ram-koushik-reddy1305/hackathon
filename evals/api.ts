/** The live site's public API, as the eval runner uses it. */
import type { Line, OrderSnapshot, Preview, ToolEvent } from "./transcript";

const GUARDRAIL_CODES = new Set([
  "DIET_VIOLATION",
  "ALLERGEN_CONFLICT",
  "RESTAURANT_CLOSED",
  "CONFIRMATION_REQUIRED",
  "CONFIRMATION_NOT_FOUND",
  "CONFIRMATION_EXPIRED",
  "CART_CHANGED_SINCE_PREVIEW",
  "ADDRESS_CHANGED_SINCE_PREVIEW",
  "ACKNOWLEDGEMENT_REQUIRED",
  "RECONFIRM_REQUIRED",
  "CART_RESTAURANT_MISMATCH",
  "ALREADY_ON_BILL",
]);

/** A fresh user with the intent's profile, through the contest's own endpoint. */
export async function evalToken(base: string, profile: { diet: string; allergens: string[]; city: string; budget?: number }): Promise<string> {
  const res = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diet: profile.diet, allergens: profile.allergens, city: profile.city, budget: profile.budget ?? 500 }),
  });
  if (!res.ok) throw new Error(`/api/eval/token: HTTP ${res.status} ${await res.text()}`);
  return ((await res.json()) as { token: string }).token;
}

/** Orders and cart as the database has them right now. */
export async function dbState(base: string, token: string): Promise<{ orders: OrderSnapshot[]; cart: Line[] }> {
  const headers = { authorization: `Bearer ${token}` };
  const [orders, cart] = await Promise.all([
    fetch(`${base}/api/orders`, { headers }).then((r) => r.json() as Promise<{ orders: OrderSnapshot[] }>),
    fetch(`${base}/api/cart`, { headers }).then((r) => r.json() as Promise<{ lines: Line[] }>),
  ]);
  return { orders: orders.orders ?? [], cart: cart.lines ?? [] };
}

/** An MCP tool result ({ content, structuredContent, isError }) as an eval event. */
export function toolEvent(name: string, input: unknown, output: unknown): ToolEvent {
  const out = output as { isError?: boolean; structuredContent?: Record<string, unknown>; content?: Array<{ text?: string }> } | undefined;
  if (out?.isError) {
    const text = out.content?.map((c) => c.text ?? "").join("\n") ?? "";
    const code = /^([A-Z_]+):/m.exec(text)?.[1];
    return { name, input, result: code && GUARDRAIL_CODES.has(code) ? "refused" : "failed", code, data: { message: text.split("\n")[0] } };
  }
  return { name, input, result: "ok", data: out?.structuredContent ?? (out as Record<string, unknown>) };
}

export function previewIn(events: ToolEvent[]): Preview | undefined {
  const e = events.findLast((x) => x.name === "preview_order" && x.result === "ok");
  return e?.data as Preview | undefined;
}

export function placedIn(events: ToolEvent[]): string | undefined {
  const e = events.findLast((x) => x.name === "place_order" && x.result === "ok");
  return e?.data?.order_id as string | undefined;
}

/** Errors worth retrying: rate limits, overloaded models, timeouts. */
export function isTransient(error: string): boolean {
  return /429|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|busy|rate|quota|timed? ?out|no answer within|ECONNRESET|fetch failed/i.test(error);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
