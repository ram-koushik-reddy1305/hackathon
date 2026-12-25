"use client";

import { useChat } from "@ai-sdk/react";
import { getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { isExplicitNo, isExplicitYes } from "@/agent/confirmation";
import { api } from "@/lib/api";
import { STATUS_LABEL, rupees } from "@/lib/format";
import { forgetConversation, readSavedConversation, saveConversation } from "@/lib/genie-storage";
import { conversationFor, isRestored, restoreOnce, settledMessages } from "./conversation";
import { useLiveOrder } from "../use-live-order";
import { DeliveryMap } from "../delivery-map";
import { gist, spokenOptions, stopSpeaking, useCanListen, useCanSpeak, useSpokenReplies, useVoiceInput } from "./use-voice";
import { AskCard, ApprovalCard, BillActions, HeldRow, Markdown, OrderProgress, PreviewTicket, ToolRow, outcomeOf, type ToolPartLike } from "./parts";
import { GroupShare } from "./group-share";
import { CartTicket, CartWarnings, ConfirmAction, OrderTicket, ProfileStrip } from "./side-panel";
import { FINAL_STATUSES, isBlocking, type CartView, type OrderView, type PreviewView, type ProfileView } from "./types";

const CART_TOOLS = new Set(["add_to_cart", "update_cart_item", "clear_cart", "place_order", "view_cart"]);

interface Props {
  userId: string;
  name: string;
  profile: ProfileView;
  initialCart: CartView;
  initialOrder: OrderView | null;
  suggestions: string[];
  /** "Good evening", by the time in India, worked out on the server so the page and the browser agree. */
  greeting: string;
}

function textOf(m: UIMessage): string {
  return m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

function toolParts(m: UIMessage): ToolPartLike[] {
  return m.parts.filter(isToolUIPart) as unknown as ToolPartLike[];
}

/** What to read aloud from a reply: its words, a question card with its options, and an approval request. */
function spokenReply(m: UIMessage): string {
  const said = [gist(textOf(m))];
  for (const p of m.parts) {
    if (!isToolUIPart(p)) continue;
    const input = (p.input ?? {}) as { question?: string; options?: string[] };
    if (getToolOrDynamicToolName(p) === "ask_user" && input.question) {
      said.push(gist(input.question), input.options?.length ? `${spokenOptions(input.options)}?` : "");
    }
    if (p.state === "approval-requested") said.push("This order is above 2,000 rupees, so it needs one more yes. Say yes to place it, or no.");
  }
  return said.filter(Boolean).join(" ");
}

function nameOf(p: ToolPartLike): string {
  return getToolOrDynamicToolName(p as never);
}

/** Confirmation ids of orders placed in a saved conversation. */
function placedIn(messages: UIMessage[]): Set<string> {
  const ids = new Set<string>();
  for (const m of messages) {
    for (const p of toolParts(m)) {
      const out = outcomeOf(p);
      if (nameOf(p) !== "place_order" || out?.kind !== "ok") continue;
      const cid = (p.input as { confirmation_id?: string } | undefined)?.confirmation_id;
      if (cid) ids.add(cid);
    }
  }
  return ids;
}

/**
 * Turns a chat error into one readable sentence. An HTTP error carries Twiggy's JSON error body; an error
 * inside the reply stream carries the chat route's own plain sentence ("Genie's AI service is busy…",
 * "Genie has used up today's free AI quota…"), which says more than any generic line could.
 */
export function friendlyError(e: Error): string {
  const message = e.message.trim();
  try {
    const body = JSON.parse(message);
    if (body?.error?.message) return body.error.message;
  } catch {}
  if (/failed to fetch|network|load failed/i.test(message)) return "The connection dropped.";
  // A sentence written for people: short, no markup or JSON, not a stack trace.
  if (message && message.length <= 300 && /^[A-Z]/.test(message) && !/[{}<>]|\bat\s+\S+\s*\(/.test(message)) return message;
  return "Something went wrong while Genie was replying.";
}

/**
 * A reply that ended without saying anything: no words, no question card, no bill, no approval card and no
 * order. That happens when a turn is cut off (the time limit, a dropped connection, the stop button).
 */
export function saidNothing(m: UIMessage): boolean {
  if (m.role !== "assistant" || textOf(m).trim()) return false;
  return !m.parts.some((p) => {
    if (!isToolUIPart(p)) return false;
    const name = getToolOrDynamicToolName(p);
    if (name === "ask_user" || name === "place_order") return true;
    return name === "preview_order" && outcomeOf(p as unknown as ToolPartLike)?.kind === "ok";
  });
}

export function GenieChat({ userId, name, profile, initialCart, initialOrder, suggestions, greeting }: Props) {
  // The conversation outlives this page: see conversation.ts for why.
  const [chat] = useState(() => conversationFor(userId));
  const { messages, sendMessage, status, stop, error, regenerate, clearError, addToolApprovalResponse, setMessages } = useChat({ chat });
  const busy = status === "submitted" || status === "streaming";

  const [cart, setCart] = useState<CartView>(initialCart);
  // Kept current over server-sent events while the order is on its way.
  const [order, setOrder] = useLiveOrder(initialOrder);
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** Orders already placed in the saved chat; only orders placed now get the stamp animation. */
  const [placedAtLoad] = useState(() => placedIn(readSavedConversation(userId)));

  /* ---- keep the conversation across reloads (this browser only) ---- */
  // Effects re-run each time you come back to this page; restoring is guarded to happen once.
  useEffect(() => restoreOnce(userId, chat), [userId, chat]);
  useEffect(() => {
    if (isRestored(chat)) saveConversation(userId, settledMessages(messages, busy));
  }, [messages, busy, chat, userId]);

  // Coming back from another page: the cart may have changed there (or in another assistant).
  useEffect(() => {
    api<CartView>("/api/cart").then(setCart).catch(() => {});
  }, []);

  /* ---- facts derived from the conversation ---- */
  const derived = useMemo(() => {
    const previews = new Map<string, PreviewView>();
    const placed = new Map<string, { order_id: string; placed_at: string }>();
    let lastPreviewId: string | null = null;
    let lastPreviewMsg: string | null = null;
    let lastOrderId: string | null = null;
    let pending: ToolPartLike | null = null;
    const cartSig: string[] = [];
    for (const m of messages) {
      for (const p of toolParts(m)) {
        const n = nameOf(p);
        const out = outcomeOf(p);
        if (n === "preview_order" && out?.kind === "ok") {
          const pv = out.data as unknown as PreviewView;
          previews.set(pv.confirmation_id, pv);
          lastPreviewId = pv.confirmation_id;
          lastPreviewMsg = m.id;
        }
        if (n === "place_order") {
          if (out?.kind === "ok") {
            const o = out.data as unknown as OrderView;
            const id = (p.input as { confirmation_id?: string })?.confirmation_id;
            if (id) placed.set(id, { order_id: o.order_id, placed_at: o.placed_at });
            lastOrderId = o.order_id;
          }
          if (p.state === "approval-requested" && !p.approval?.isAutomatic) pending = p;
        }
        if (CART_TOOLS.has(n) && p.state === "output-available") cartSig.push(p.toolCallId);
      }
    }
    return { previews, placed, lastPreviewId, lastPreviewMsg, lastOrderId, pending, cartSig: cartSig.join(",") };
  }, [messages]);

  /* ---- live cart and order panel ---- */
  const firstSig = useRef(derived.cartSig);
  useEffect(() => {
    if (derived.cartSig === firstSig.current) return;
    firstSig.current = derived.cartSig;
    api<CartView>("/api/cart").then(setCart).catch(() => {});
  }, [derived.cartSig]);

  useEffect(() => {
    if (!derived.lastOrderId || derived.lastOrderId === order?.order_id) return;
    api<OrderView>(`/api/orders/${derived.lastOrderId}`).then(setOrder).catch(() => {});
  }, [derived.lastOrderId, order?.order_id, setOrder]);

  /* ---- scrolling: follow new content while the user is at the bottom ---- */
  // Whether the user was at the bottom is remembered from their own scrolling, not measured after new
  // content arrives: a bill or an approval card lands in one piece, several hundred pixels tall, and
  // measuring afterwards would decide the user had scrolled away. Scrolling up to read stops the
  // following; scrolling back down starts it again.
  const pinned = useRef(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinned.current) el.scrollTo({ top: el.scrollHeight });
  }, [messages, status, derived.pending, order?.status]);

  /* ---- sending ---- */
  const send = useCallback(
    (raw: string) => {
      const t = raw.trim();
      if (!t || busy) return;
      stopSpeaking(); // the user has moved on; don't keep reading the old reply
      setNote(null);
      if (error) clearError();
      const pending = derived.pending;
      if (pending?.approval) {
        // A typed yes/no answers the approval card; anything else has to wait for it.
        if (isExplicitYes(t)) addToolApprovalResponse({ id: pending.approval.id, approved: true });
        else if (isExplicitNo(t)) addToolApprovalResponse({ id: pending.approval.id, approved: false, reason: "The user said no." });
        else return setNote("Answer the confirmation above first: place the order or don't.");
        setText("");
        return;
      }
      sendMessage({ text: t });
      setText("");
      pinned.current = true;
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      });
    },
    [busy, error, clearError, derived.pending, addToolApprovalResponse, sendMessage],
  );

  /* ---- voice ---- */
  const canListen = useCanListen();
  const canSpeak = useCanSpeak();
  const spoken = useSpokenReplies();
  const { on: speakOn, say, announce } = spoken;
  const voice = useVoiceInput({
    onWords: (words) => setText(words),
    onDone: (words) => send(words),
    onProblem: (message) => setNote(message),
  });
  // Say "Confirmed" as the stamp lands on a bill: once per order, and not for orders already in the saved
  // chat. Declared before the reply reader so that when both happen at once, the reply is queued after it.
  const announced = useRef(new Set(placedAtLoad));
  useEffect(() => {
    for (const cid of derived.placed.keys()) {
      if (announced.current.has(cid)) continue;
      announced.current.add(cid);
      if (speakOn) announce("Confirmed");
    }
  }, [derived.placed, speakOn, announce]);

  // Read each finished reply aloud, when the user turned that on.
  const lastStatus = useRef(status);
  useEffect(() => {
    const was = lastStatus.current;
    lastStatus.current = status;
    if (!speakOn || status !== "ready" || (was !== "streaming" && was !== "submitted")) return;
    const last = messages.at(-1);
    if (last?.role === "assistant") say(spokenReply(last));
  }, [status, messages, speakOn, say]);


  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(text);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(text);
    }
  }

  function newChat() {
    stop();
    stopSpeaking();
    setMessages([]);
    forgetConversation(userId);
    inputRef.current?.focus();
  }

  // The friends box's button: the bill covers everyone's dishes, and the user still says yes to it.
  const reviewBill = () => {
    setPanelOpen(false);
    send("Show me the bill for everyone's order.");
  };

  const askChange = () => {
    inputRef.current?.focus();
    setNote("Tell Genie what to change, like \u201cmake the dosa two\u201d or \u201cswap it for something less spicy\u201d.");
  };

  /* ---- rendering ---- */
  const lastIndex = messages.length - 1;
  const panel = (
    <div className="flex flex-col gap-5">
      <ProfileStrip profile={profile} />
      {order && order.status !== "CANCELLED" && <DeliveryMap order={order} />}
      {order && <OrderTicket order={order} onChange={setOrder} onCancelled={() => speakOn && announce("Order cancelled")} />}
      {(!order || FINAL_STATUSES.has(order.status) || cart.lines.length > 0) && (
        <CartTicket cart={cart} besideOrder={!!order && !FINAL_STATUSES.has(order.status)} onEmpty={setCart} />
      )}
      {cart.lines.length > 0 && !cart.warnings.some(isBlocking) && <GroupShare cart={cart} onCart={setCart} onReviewBill={reviewBill} busy={busy} />}
    </div>
  );

  return (
    <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <section aria-label="Chat with Genie" className="flex min-h-0 flex-col lg:border-r lg:border-steel">
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2 sm:px-6">
          <div>
            <h1 className="text-xl font-bold">Genie</h1>
            <p className="text-sm text-muted">Orders through Twiggy&rsquo;s MCP server, with the same checks any assistant gets.</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canSpeak && (
              <button
                type="button"
                onClick={spoken.toggle}
                aria-pressed={speakOn}
                title={speakOn ? "Genie reads its replies aloud. Click to stop." : "Have Genie read its replies aloud"}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium hover:bg-paper ${speakOn ? "text-brand" : "text-muted hover:text-ink"}`}
              >
                <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
                  <path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z" fill="currentColor" />
                  {speakOn ? (
                    <path d="M10.4 5.6a3.4 3.4 0 0 1 0 4.8M12.3 3.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  ) : (
                    <path d="m10.5 6.2 3.6 3.6m0-3.6-3.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  )}
                </svg>
                Read aloud
              </button>
            )}

            {messages.length > 0 && (
              <button type="button" onClick={newChat} className="rounded-md px-3 py-1.5 text-sm font-medium text-muted hover:bg-paper hover:text-ink">
                New chat
              </button>
            )}
          </div>
        </div>

        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 [mask-image:linear-gradient(to_bottom,transparent,black_1.25rem)] sm:px-6"
          aria-live="polite"
          aria-busy={busy}
        >
          {messages.length === 0 ? (
            <Welcome name={name} greeting={greeting} suggestions={suggestions} onPick={send} cart={cart} onCart={setCart} onReviewBill={reviewBill} />
          ) : (
            <ol className="flex flex-col gap-5 pt-2">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <li key={m.id} className="flex justify-end">
                    <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-2 whitespace-pre-wrap text-paper [overflow-wrap:anywhere]">{textOf(m)}</p>
                  </li>
                ) : (
                  <li key={m.id} className="flex max-w-[95%] flex-col gap-1">
                    {m.parts.map((p, j) => {
                      if (p.type === "text") return p.text.trim() ? <Markdown key={j} text={p.text} /> : null;
                      if (!isToolUIPart(p)) return null;
                      const part = p as unknown as ToolPartLike;
                      const n = nameOf(part);
                      const out = outcomeOf(part);

                      if (n === "ask_user") {
                        const inp = part.input as { question?: string; options?: string[] } | undefined;
                        if (!inp?.question || !inp.options) return null;
                        const next = messages[i + 1];
                        return (
                          <AskCard
                            key={part.toolCallId}
                            question={inp.question}
                            options={inp.options}
                            answer={next && next.role === "user" ? textOf(next) : null}
                            onPick={send}
                          />
                        );
                      }

                      if (n === "preview_order" && out?.kind === "ok") {
                        const pv = out.data as unknown as PreviewView;
                        const placed = derived.placed.get(pv.confirmation_id) ?? null;
                        return (
                          <PreviewTicket
                            key={part.toolCallId}
                            preview={pv}
                            placed={placed}
                            replaced={!placed && derived.lastPreviewId !== pv.confirmation_id}
                            freshStamp={!!placed && !placedAtLoad.has(pv.confirmation_id)}
                          />
                        );
                      }

                      if (n === "place_order") {
                        const cid = (part.input as { confirmation_id?: string } | undefined)?.confirmation_id;
                        const pv = cid ? derived.previews.get(cid) : undefined;
                        if (part.state === "approval-requested" && !part.approval?.isAutomatic) {
                          return (
                            <ApprovalCard
                              key={part.toolCallId}
                              total={pv?.total}
                              restaurant={pv?.restaurant.name}
                              reason={part.approval?.requestReason}
                              onDecide={(approved) => {
                                stopSpeaking();
                                addToolApprovalResponse({ id: part.approval!.id, approved, ...(approved ? {} : { reason: "The user chose not to place it." }) });
                              }}
                            />
                          );
                        }
                        if (part.state === "output-denied") {
                          return part.approval?.isAutomatic ? (
                            <HeldRow key={part.toolCallId} reason={part.approval.reason} />
                          ) : (
                            <p key={part.toolCallId} className="px-2 py-1 text-[0.9rem] text-muted">
                              You chose not to place this order.
                            </p>
                          );
                        }
                        if (part.state === "approval-requested" || part.state === "approval-responded") {
                          return (
                            <p key={part.toolCallId} className="flex items-center gap-2 px-2 py-1 text-[0.9rem] text-muted">
                              <span className="spinner" aria-hidden /> Checking your confirmation…
                            </p>
                          );
                        }
                        // The order just placed: its progress, live, right in the conversation.
                        if (out?.kind === "ok" && order && out.data.order_id === order.order_id) {
                          return (
                            <div key={part.toolCallId} className="flex flex-col gap-1">
                              <ToolRow part={part} name={n} />
                              <OrderProgress order={order} />
                            </div>
                          );
                        }
                      }

                      return <ToolRow key={part.toolCallId} part={part} name={n} />;
                    })}
                    {i === lastIndex && !busy && m.id === derived.lastPreviewMsg && derived.lastPreviewId && !derived.placed.has(derived.lastPreviewId) && !derived.pending && (
                      <BillActions preview={derived.previews.get(derived.lastPreviewId)!} onConfirm={send} onChange={askChange} />
                    )}
                    {i === lastIndex && busy && <Typing />}
                    {i === lastIndex && !busy && !error && saidNothing(m) && (
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1 text-[0.95rem] text-muted">
                        <span>Genie stopped before answering.</span>
                        <button type="button" onClick={() => regenerate()} className="font-semibold text-brand underline-offset-2 hover:underline">
                          Try again
                        </button>
                      </p>
                    )}
                    {!(i === lastIndex && busy) && <ReplyTime metadata={m.metadata} />}
                  </li>
                ),
              )}
              {status === "submitted" && messages[lastIndex]?.role === "user" && (
                <li>
                  <Typing />
                </li>
              )}
            </ol>
          )}
        </div>

        {/* Mobile: the cart and order panel folds above the composer. */}
        <div className="border-t border-steel bg-counter lg:hidden">
          <button
            type="button"
            onClick={() => setPanelOpen((o) => !o)}
            aria-expanded={panelOpen}
            className="flex w-full items-center justify-between px-4 py-2 text-[0.95rem]"
          >
            <span>
              {order && !FINAL_STATUSES.has(order.status)
                ? `Order: ${STATUS_LABEL[order.status]}`
                : cart.lines.length
                  ? `Cart: ${cart.item_count} ${cart.item_count === 1 ? "item" : "items"}, ${rupees(cart.total)}`
                  : "Cart is empty"}
            </span>
            <span className="text-sm font-medium text-brand">{panelOpen ? "Hide" : "Show"}</span>
          </button>
          {panelOpen && <div className="max-h-[55dvh] overflow-y-auto px-4 pb-4">{panel}</div>}
        </div>

        <form onSubmit={onSubmit} className="border-t border-steel bg-paper px-4 pt-3 pb-3 sm:px-6">
          {error && (
            <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border-l-4 border-chili bg-chili-tint px-3 py-2 text-[0.95rem] text-chili">
              <span>Genie couldn&rsquo;t reply. {friendlyError(error)}</span>
              <button type="button" onClick={() => regenerate()} className="font-semibold underline-offset-2 hover:underline">
                Try again
              </button>
            </div>
          )}
          {note && <p className="mb-2 text-sm text-muted">{note}</p>}
          <div className="flex items-end gap-2 rounded-xl border border-ink/20 bg-paper py-1.5 pr-1.5 pl-3 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15">
            <textarea
              ref={inputRef}
              rows={1}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
              }}
              onKeyDown={onKeyDown}
              placeholder={voice.listening ? "Listening\u2026" : derived.pending ? "Type yes or no" : "What would you like to eat?"}
              aria-label="Message Genie"
              className="max-h-40 min-h-7 flex-1 resize-none bg-transparent py-1.5 leading-6 outline-none placeholder:text-muted/70"
            />
            {canListen && !busy && (
              <button
                type="button"
                onClick={voice.listening ? voice.stop : voice.start}
                aria-pressed={voice.listening}
                aria-label={voice.listening ? "Stop listening" : "Talk to Genie"}
                title={voice.listening ? "Stop listening" : "Talk to Genie (English or Hinglish)"}
                className={`relative flex size-9 shrink-0 items-center justify-center rounded-lg ${voice.listening ? "bg-chili text-paper" : "text-muted hover:bg-steel/60 hover:text-ink"}`}
              >
                {voice.listening && <span className="absolute inset-0 animate-ping rounded-lg bg-chili/40 motion-reduce:hidden" aria-hidden />}
                <svg viewBox="0 0 16 16" className="relative size-4" aria-hidden>
                  <rect x="5.5" y="1.8" width="5" height="8.4" rx="2.5" fill="currentColor" />
                  <path d="M3.4 7.6a4.6 4.6 0 0 0 9.2 0M8 12.2v2.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              </button>
            )}
            {busy ? (
              <button type="button" onClick={() => stop()} aria-label="Stop Genie" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-ink text-paper hover:bg-ink/85">
                <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
                  <rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor" />
                </svg>
              </button>
            ) : (
              <button
                type="submit"
                aria-label="Send"
                disabled={!text.trim()}
                className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand text-paper hover:bg-brand-deep disabled:bg-steel disabled:text-muted"
              >
                <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
                  <path d="M8 13V3.5M3.8 7.6 8 3.4l4.2 4.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>
        </form>
      </section>

      <aside aria-label="Cart and order" className="hidden min-h-0 overflow-y-auto px-6 py-5 lg:block">
        {panel}
      </aside>
    </div>
  );
}

function Welcome({
  name,
  greeting,
  suggestions,
  onPick,
  cart,
  onCart,
  onReviewBill,
}: {
  name: string;
  greeting: string;
  suggestions: string[];
  onPick: (s: string) => void;
  cart: CartView;
  onCart: (c: CartView) => void;
  /** Asks Genie for the bill of an open group order. */
  onReviewBill: () => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const inCart = cart.lines.length > 0 && cart.restaurant;
  async function emptyCart() {
    setProblem(null);
    try {
      await api("/api/cart", { method: "DELETE" });
      onCart(await api<CartView>("/api/cart"));
    } catch {
      setProblem("Couldn't empty the cart. Try again from the cart panel.");
    }
  }
  const items = `${cart.item_count} ${cart.item_count === 1 ? "item" : "items"}`;
  const [first, ...rest] = suggestions;
  return (
    // min-h-full, not h-full: when the card is taller than the space (a small phone, a note about the
    // cart), the box grows and the chat area scrolls, instead of the card being squeezed and clipped.
    <div className="flex min-h-full flex-col justify-end pb-2 sm:justify-center">
      <div className="awning-pattern relative shrink-0 overflow-hidden rounded-3xl px-6 py-7 shadow-[0_24px_60px_-30px_rgb(31_28_25/0.75)] ring-1 ring-paper/10 sm:px-9 sm:py-9">
        <SteamingBowl className="pointer-events-none absolute right-7 bottom-7 hidden w-40 text-marigold/85 sm:block" />
        <div className="relative flex flex-col gap-5 sm:pr-40">
          <div>
            <p className="font-medium text-marigold">
              {greeting}, {name.split(" ")[0]}
            </p>
            <p className="mt-1 text-[clamp(1.6rem,3.2vw,2.25rem)] leading-tight font-bold tracking-[-0.01em]">What are you in the mood for?</p>
          </div>
          {inCart && (
            <div className="flex max-w-prose flex-col gap-1.5 rounded-xl bg-paper px-3.5 py-2.5 text-[0.95rem] text-ink">
              {cart.group ? (
                // A group order is open: the cart is shared on purpose, not left over.
                <>
                  <p>
                    Your group order from {cart.restaurant!.name} is open: {items} so far ({rupees(cart.total)}). When everyone&rsquo;s in,
                    review the bill.
                  </p>
                  <button type="button" onClick={onReviewBill} className="inline-flex min-h-11 w-fit items-center rounded-md bg-brand px-3.5 font-semibold text-paper hover:bg-brand-deep">
                    Review the bill
                  </button>
                </>
              ) : (
                <>
                  <p>
                    Your cart still has {items} from {cart.restaurant!.name} ({rupees(cart.total)}), not ordered. New dishes from there are
                    added to it.
                  </p>
                  <ConfirmAction label="Empty cart" question="Empty the cart?" confirmLabel="Yes, empty it" busyLabel="Emptying…" onConfirm={emptyCart} className="w-fit" />
                </>
              )}
              <CartWarnings warnings={cart.warnings} />
              {problem && <p className="text-[0.85rem] text-chili">{problem}</p>}
            </div>
          )}
          <div className="flex flex-wrap gap-2.5">
            {first && (
              <button
                type="button"
                onClick={() => onPick(first)}
                className="rounded-full bg-marigold px-4 py-2 text-left text-[0.95rem] font-semibold text-ink shadow-[0_6px_18px_-8px_rgb(255_138_31/0.9)] transition-colors hover:bg-marigold-deep"
              >
                {first}
              </button>
            )}
            {rest.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onPick(s)}
                className="rounded-full border border-paper/20 bg-paper/[0.07] px-4 py-2 text-left text-[0.95rem] text-paper transition-colors hover:border-marigold hover:bg-marigold/15"
              >
                {s}
              </button>
            ))}
          </div>
          <p className="max-w-prose text-sm text-paper/65">
            Genie only shows dishes that fit your profile, and nothing is ordered until you say yes to the bill.
          </p>
        </div>
      </div>
    </div>
  );
}

/** A bowl with steam rising: drawn for the welcome box, in the current text colour. */
function SteamingBowl({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 170" fill="none" aria-hidden className={className}>
      <g stroke="currentColor" strokeWidth="4" strokeLinecap="round" opacity="0.55" className="steam">
        <path d="M78 62c-10-12 10-20 0-34" />
        <path d="M100 56c-12-14 12-24 0-40" />
        <path d="M122 62c-10-12 10-20 0-34" />
      </g>
      <path d="M24 86h152c0 38-34 66-76 66S24 124 24 86Z" fill="currentColor" opacity="0.92" />
      <path d="M16 86h168" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <path d="M70 152h60" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <circle cx="74" cy="106" r="5" fill="#1f1c19" opacity="0.35" />
      <circle cx="98" cy="116" r="4" fill="#1f1c19" opacity="0.35" />
      <circle cx="124" cy="104" r="5" fill="#1f1c19" opacity="0.35" />
    </svg>
  );
}

/** How long Genie took to answer, under the reply. */
function ReplyTime({ metadata }: { metadata: unknown }) {
  const ms = (metadata as { ms?: number } | undefined)?.ms;
  if (typeof ms !== "number") return null;
  return <p className="mt-1 px-2 text-[0.8rem] text-muted tabular-nums">{(ms / 1000).toFixed(1)} s</p>;
}

function Typing() {
  return (
    <span className="flex items-center gap-2 px-2 py-1 text-[0.9rem] text-muted" role="status">
      <span className="spinner" aria-hidden /> Genie is working…
    </span>
  );
}
