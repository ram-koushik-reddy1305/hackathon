"use client";

import { useEffect, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { STATUS_LABEL, cx, istTime, minutes, rupees } from "@/lib/format";
import { Stamp, Ticket, TicketRow, TicketRule } from "../ticket";
import { waitingUntil, type CartView, type OrderView, type PreviewView } from "./types";

/* ------------------------------------------------------------------ */
/* Tool parts as the AI SDK streams them                               */
/* ------------------------------------------------------------------ */

export interface ToolPartLike {
  type: string;
  toolCallId: string;
  toolName?: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean; reason?: string; isAutomatic?: boolean; requestReason?: string };
}

export type McpOutcome =
  | { kind: "ok"; data: Record<string, unknown> }
  | { kind: "refused"; code: string; message: string; hint?: string }
  | { kind: "failed"; message: string };

/** Guardrail refusals from the server, as opposed to plain failures. */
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
  "CANCEL_NOT_ALLOWED",
  "CART_RESTAURANT_MISMATCH",
  "ALREADY_ON_BILL",
]);

/** MCP tool results arrive as { content, structuredContent, isError }. */
export function outcomeOf(part: ToolPartLike): McpOutcome | null {
  if (part.state === "output-error") return { kind: "failed", message: part.errorText ?? "The tool call failed." };
  if (part.state !== "output-available") return null;
  const out = part.output as { isError?: boolean; structuredContent?: Record<string, unknown>; content?: Array<{ text?: string }> } | undefined;
  if (out?.isError) {
    const text = out.content?.map((c) => c.text ?? "").join("\n") ?? "";
    const m = /^([A-Z_]+): (.*)$/m.exec(text);
    const hint = /^What to do: (.*)$/m.exec(text)?.[1];
    if (m) return GUARDRAIL_CODES.has(m[1]) ? { kind: "refused", code: m[1], message: m[2], hint } : { kind: "failed", message: m[2] };
    return { kind: "failed", message: text || "The tool call failed." };
  }
  return { kind: "ok", data: out?.structuredContent ?? (out as Record<string, unknown>) ?? {} };
}

/* ------------------------------------------------------------------ */
/* One row per tool call: the visible trace                            */
/* ------------------------------------------------------------------ */

const TOOL_TITLES: Record<string, string> = {
  search_restaurants: "Searched restaurants",
  get_menu: "Opened a menu",
  add_to_cart: "Added to cart",
  update_cart_item: "Changed the cart",
  view_cart: "Checked the cart",
  clear_cart: "Emptied the cart",
  preview_order: "Prepared the bill",
  place_order: "Placed the order",
  track_order: "Checked the order",
  cancel_order: "Cancelled the order",
  list_orders: "Looked up your orders",
  get_profile: "Read your profile",
  get_usual: "Looked up your usual",
  remember_preference: "Remembered that",
  forget_preference: "Forgot that",
  suggest_dishes: "Checked the time and weather",
};

function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

function describe(name: string, input: Record<string, unknown>, out: McpOutcome | null): { title: string; detail?: string; result?: string } {
  const data = out?.kind === "ok" ? out.data : {};
  switch (name) {
    case "search_restaurants": {
      const bits = [
        str(input.query),
        str(input.cuisine),
        typeof input.max_price === "number" ? `under ${rupees(input.max_price)}` : undefined,
        typeof input.max_eta_minutes === "number" ? `within ${input.max_eta_minutes} min` : undefined,
        input.veg_only ? "veg only" : undefined,
      ].filter(Boolean);
      const n = typeof data.total_matches === "number" ? data.total_matches : undefined;
      return { title: TOOL_TITLES[name], detail: bits.join(", ") || undefined, result: n === undefined ? undefined : n === 0 ? "no matches" : `${n} found` };
    }
    case "get_menu": {
      const r = data.restaurant as { name?: string } | undefined;
      return { title: TOOL_TITLES[name], detail: r?.name, result: typeof data.safe_count === "number" ? `${data.safe_count} safe for you` : undefined };
    }
    case "add_to_cart":
    case "update_cart_item": {
      const cart = data as Partial<CartView>;
      const line = cart.lines?.find((l) => l.dish_id === input.dish_id);
      if (name === "update_cart_item" && input.quantity === 0) return { title: "Removed from cart", detail: str(input.dish_id) };
      return { title: TOOL_TITLES[name], detail: line ? `${line.name} ×${line.quantity}` : str(input.dish_id) };
    }
    case "view_cart": {
      const cart = data as Partial<CartView>;
      return { title: TOOL_TITLES[name], result: cart.item_count ? `${cart.item_count} items, ${rupees(cart.total ?? 0)}` : cart.lines ? "empty" : undefined };
    }
    case "suggest_dishes": {
      const w = data.weather as { summary?: string } | null | undefined;
      const n = Array.isArray(data.suggestions) ? data.suggestions.length : undefined;
      return {
        title: TOOL_TITLES[name],
        detail: [str(data.meal), w?.summary].filter(Boolean).join(", ") || undefined,
        result: n === undefined ? undefined : n === 0 ? "nothing open" : `${n} ideas`,
      };
    }
    case "track_order": {
      const o = data as Partial<OrderView>;
      return { title: TOOL_TITLES[name], result: o.status ? STATUS_LABEL[o.status] : undefined };
    }
    default:
      return { title: TOOL_TITLES[name] ?? name.replace(/_/g, " ") };
  }
}

export function ToolRow({ part, name }: { part: ToolPartLike; name: string }) {
  const out = outcomeOf(part);
  const running = !out && part.state !== "output-denied";
  const input = (part.input ?? {}) as Record<string, unknown>;
  const { title, detail, result } = describe(name, input, out);

  let icon: ReactNode = <span className="spinner" aria-label="Working" />;
  let tone = "text-ink";
  let line = title;
  let sub: string | undefined;
  if (out?.kind === "ok") icon = <Check />;
  if (out?.kind === "refused") {
    icon = <Shield />;
    tone = "text-chili";
    line = "Twiggy refused";
    sub = out.message;
  }
  // Not a failure: the server's own "ask again above ₹2,000" step.
  if (out?.kind === "refused" && out.code === "RECONFIRM_REQUIRED") {
    tone = "text-ink";
    line = "Twiggy asked for a second confirmation";
    sub = "Orders above ₹2,000 need one more yes.";
  }
  if (out?.kind === "failed") {
    icon = <Alert />;
    tone = "text-chili";
    line = `${title}: failed`;
    sub = out.message;
  }

  return (
    <details className="group rounded-md text-[0.9rem] open:bg-paper open:ring-1 open:ring-steel">
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded-md px-2 py-1 hover:bg-paper/70 [&::-webkit-details-marker]:hidden">
        <span className="mt-[0.3rem] flex size-4 shrink-0 items-center justify-center">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className={cx("font-medium", tone)}>{running ? `${title}…` : line}</span>
          {detail && !sub && <span className="text-muted"> {detail}</span>}
          {result && !sub && <span className="text-muted">, {result}</span>}
          {sub && <span className="block text-muted">{sub}</span>}
        </span>
        <span aria-hidden className="mt-[0.15rem] text-muted transition-transform group-open:rotate-90">
          ›
        </span>
        <span className="sr-only">Show details</span>
      </summary>
      <div className="flex flex-col gap-2 px-2 pt-1 pb-2">
        <code className="text-xs font-semibold text-muted">{name}</code>
        <Json label="Input" value={part.input} />
        {part.state === "output-available" && <Json label="Result" value={(part.output as { structuredContent?: unknown })?.structuredContent ?? part.output} />}
        {part.state === "output-error" && <Json label="Error" value={part.errorText} />}
      </div>
    </details>
  );
}

function Json({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <pre className="mt-0.5 max-h-64 overflow-auto rounded bg-counter p-2 text-xs leading-relaxed">{JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}

/** place_order was stopped by Genie's confirmation gate before reaching the server. */
export function HeldRow({ reason }: { reason?: string }) {
  return (
    <div className="flex items-start gap-2 px-2 py-1 text-[0.9rem]">
      <span className="mt-[0.3rem] flex size-4 shrink-0 items-center justify-center text-stamp">
        <Lock />
      </span>
      <span>
        <span className="font-medium text-stamp">Order held until you confirm</span>
        {reason && <span className="block text-muted">{reason}</span>}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The bill: preview_order rendered as a KOT ticket                    */
/* ------------------------------------------------------------------ */

function useSecondsLeft(expiresAt: string): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 1000));
}

export function PreviewTicket({
  preview,
  placed,
  replaced = false,
  freshStamp,
}: {
  preview: PreviewView;
  placed: { order_id: string; placed_at: string } | null;
  /** A newer bill came after this one and this one was never ordered. */
  replaced?: boolean;
  freshStamp: boolean;
}) {
  const left = useSecondsLeft(preview.expires_at);
  const expired = left === 0 && !placed;
  const stale = !placed && (replaced || expired);
  return (
    <div className={cx("my-2 max-w-sm", stale && "opacity-55")}>
      <Ticket className="relative" aria-label={placed ? "Placed order" : "Order preview"}>
        <TicketRow left={<span className="font-bold">TWIGGY</span>} right="BILL" />
        <div className="font-bold">{preview.restaurant.name}</div>
        <div className="text-[0.8rem] break-all opacity-70">No. {preview.confirmation_id}</div>
        <TicketRule />
        <ul className="flex flex-col gap-1">
          {preview.lines.map((l, i) => (
            <li key={i} className="grid grid-cols-[auto_1fr_auto] gap-x-2 tabular-nums">
              <span>{l.quantity}×</span>
              <span>{l.name}</span>
              <span>{rupees(l.line_total)}</span>
            </li>
          ))}
        </ul>
        <TicketRule />
        <TicketRow left="Delivery" right={preview.delivery_fee ? rupees(preview.delivery_fee) : "Free"} />
        <TicketRow left={<span className="font-bold">Total</span>} right={<span className="font-bold">{rupees(preview.total)}</span>} />
        <p className="mt-2">
          To {preview.deliver_to.area}
          {preview.deliver_to.line ? `, ${preview.deliver_to.line}` : ""}
        </p>
        <p>{preview.scheduled_for ? preview.schedule_note : `Arrives in about ${minutes(preview.eta_minutes)}`}</p>
        {preview.warnings.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 text-[0.85rem] text-turmeric">
            {preview.warnings.map((w) => (
              <li key={w.code}>! {w.message}</li>
            ))}
          </ul>
        )}
        <TicketRule />
        <p className="text-[0.8rem] opacity-70">
          {placed
            ? `Placed at ${istTime(placed.placed_at)}`
            : replaced
              ? "Not ordered. A newer bill replaced this one."
              : expired
                ? "Not ordered. This bill has expired."
                : `Valid for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}, single use`}
        </p>
        {placed && (
          <>
            {/* A clear strip so the stamp never sits on top of the bill's text. */}
            <div className="h-20" aria-hidden />
            <div className="pointer-events-none absolute right-4 bottom-8">
              <Stamp sub={placed.order_id.toUpperCase()} fresh={freshStamp} />
            </div>
          </>
        )}
      </Ticket>
    </div>
  );
}

/** "Yes, place it" for the latest bill, shown after Genie's question. Gone once the bill expires. */
export function BillActions({ preview, onConfirm, onChange }: { preview: PreviewView; onConfirm: (text: string) => void; onChange: () => void }) {
  const left = useSecondsLeft(preview.expires_at);
  if (left === 0) return <p className="text-sm text-muted">That bill has expired. Ask Genie for a fresh one to order it.</p>;
  const overBudget = preview.warnings.some((w) => w.code === "OVER_BUDGET");
  return (
    <div className="mt-1 flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => onConfirm(overBudget ? "Yes, place it. Going over my budget is fine." : "Yes, place it.")}
        className="h-10 rounded-md bg-brand px-4 font-semibold text-paper hover:bg-brand-deep"
      >
        Yes, place it for {rupees(preview.total)}
      </button>
      <button type="button" onClick={onChange} className="h-10 rounded-md border border-ink/20 bg-paper px-4 font-medium hover:border-ink/40">
        Change something
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The order's progress, live, inside the conversation                 */
/* ------------------------------------------------------------------ */

export function OrderProgress({ order }: { order: OrderView }) {
  const cancelled = order.status === "CANCELLED";
  const current = order.timeline.filter((s) => s.done).at(-1)?.status;
  const arrival = "arrives_at" in order ? order : null;
  const opensAt = waitingUntil(order);
  return (
    <div className="my-1 max-w-md rounded-lg bg-paper px-4 py-3 ring-1 ring-steel" aria-live="polite">
      {cancelled ? (
        <p className="font-medium text-chili">This order was cancelled.</p>
      ) : (
        <>
          <ol className="flex items-center gap-1.5" aria-label="Order progress">
            {order.timeline.map((s, i) => (
              <li key={s.status} className="flex flex-1 items-center gap-1.5" title={STATUS_LABEL[s.status]}>
                <span
                  aria-hidden
                  className={cx(
                    "size-2.5 shrink-0 rounded-full",
                    s.done ? (s.status === current && order.status !== "DELIVERED" ? "bg-brand ring-4 ring-brand/20" : "bg-brand") : "bg-steel",
                  )}
                />
                {i < order.timeline.length - 1 && <span aria-hidden className={cx("h-0.5 flex-1 rounded", s.done ? "bg-brand/60" : "bg-steel")} />}
                <span className="sr-only">
                  {STATUS_LABEL[s.status]}
                  {s.done ? `, at ${istTime(s.at)}` : ", not yet"}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[0.95rem]">
            <span className="font-semibold">{STATUS_LABEL[order.status]}.</span>{" "}
            {order.status === "DELIVERED"
              ? "Enjoy your meal."
              : opensAt
                ? `Waiting for ${order.restaurant.name} to open at ${istTime(opensAt)}.${arrival ? ` Arrives at ${istTime(arrival.arrives_at)}.` : ""}`
                : arrival
                  ? `Arrives at ${istTime(arrival.arrives_at)}, in about ${arrival.minutes_remaining} min.`
                  : ""}
          </p>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Above ₹2,000: one more explicit approval                            */
/* ------------------------------------------------------------------ */

export function ApprovalCard({
  total,
  restaurant,
  reason,
  onDecide,
}: {
  total?: number;
  restaurant?: string;
  reason?: string;
  onDecide: (approved: boolean) => void;
}) {
  return (
    <div role="group" aria-label="Confirm a large order" className="my-2 max-w-sm rounded-lg border-2 border-turmeric/60 bg-turmeric-tint p-4">
      <p className="font-semibold">{total ? `${rupees(total)} is more than ₹2,000.` : "This order is more than ₹2,000."}</p>
      <p className="mt-1 text-[0.95rem] text-muted">{reason ?? `Large orders need one more confirmation${restaurant ? ` before ${restaurant} gets it` : ""}.`}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => onDecide(true)} className="h-10 rounded-md bg-brand px-4 font-semibold text-paper hover:bg-brand-deep">
          Place order{total ? ` for ${rupees(total)}` : ""}
        </button>
        <button type="button" onClick={() => onDecide(false)} className="h-10 rounded-md border border-ink/20 bg-paper px-4 font-medium hover:border-ink/40">
          Don&rsquo;t place it
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ask_user: one question, tappable answers                            */
/* ------------------------------------------------------------------ */

export function AskCard({
  question,
  options,
  answer,
  onPick,
}: {
  question: string;
  options: string[];
  answer: string | null;
  onPick: (option: string) => void;
}) {
  return (
    <div className="my-1 flex flex-col gap-2">
      <p className="text-[1.02rem]">{question}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const chosen = answer?.trim().toLowerCase() === o.trim().toLowerCase();
          return (
            <button
              key={o}
              type="button"
              disabled={answer !== null}
              onClick={() => onPick(o)}
              className={cx(
                "rounded-full border px-3.5 py-1.5 text-[0.95rem] transition-colors",
                chosen ? "border-brand bg-brand text-paper" : "border-ink/20 bg-paper hover:border-brand hover:text-brand disabled:opacity-50 disabled:hover:border-ink/20 disabled:hover:text-ink",
              )}
            >
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function Markdown({ text }: { text: string }) {
  return (
    <div className="genie-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 text-sprout" aria-label="Done">
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Shield() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 text-chili" aria-label="Refused">
      <path d="M8 1.5 13.5 3.5v4c0 3.4-2.3 5.9-5.5 7-3.2-1.1-5.5-3.6-5.5-7v-4Z" fill="currentColor" opacity="0.15" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.6 5.6 10.4 10.4M10.4 5.6 5.6 10.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function Alert() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 text-chili" aria-label="Failed">
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.5v4.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="8" cy="11.2" r="0.95" fill="currentColor" />
    </svg>
  );
}

function Lock() {
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-label="Held">
      <rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" opacity="0.15" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.3 7V5.2a2.7 2.7 0 0 1 5.4 0V7" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
