"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { api } from "@/lib/api";
import { istTime, minutes, rupees } from "@/lib/format";
import type { groupForGuest } from "@/server/group";
import { FoodMark, Ticket, TicketRow, TicketRule, TicketSteps } from "./ticket";

// Type-only: the browser gets the shape, not the server code.
export type GroupView = Awaited<ReturnType<typeof groupForGuest>>;

const FINAL = new Set(["DELIVERED", "CANCELLED"]);

/** What happened to the order, in one sentence for the friend. */
function orderNews(g: GroupView, host: string): string {
  const o = g.order;
  const to = g.host.area || "the address";
  const when = o?.arrives_at ? istTime(o.arrives_at) : null;
  const eta = when ? ` It should reach ${to} around ${when}.` : "";
  switch (o?.status) {
    case "PLACED":
      return `Waiting for ${g.restaurant.name} to accept it.${eta}`;
    case "ACCEPTED":
      return `${g.restaurant.name} accepted it.${eta}`;
    case "PREPARING":
      return `${g.restaurant.name} is cooking it.${eta}`;
    case "OUT_FOR_DELIVERY":
      return `It's on the way to ${to}${when ? ` and should arrive around ${when}` : ""}.`;
    case "DELIVERED":
      return `It was delivered to ${to}. Enjoy your meal.`;
    case "CANCELLED":
      return `${host} cancelled it, so nothing is on the way.`;
    default:
      return `${host} ordered from ${g.restaurant.name}.`;
  }
}

/**
 * A friend's side of a group order: pick dishes from the host's restaurant,
 * checked against your own profile. The page keeps itself current: other
 * friends' picks while the group is open, then the order's progress once the
 * host places it.
 */
export function GroupPicker({ initial }: { initial: GroupView }) {
  const [g, setG] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** Bumped on each change you make, so a refresh started before it can't undo it on screen. */
  const edits = useRef(0);
  const qty = (id: string) => g.mine.find((m) => m.dish_id === id)?.quantity ?? 0;
  const myTotal = g.mine.reduce((s, m) => s + m.price * m.quantity, 0);
  const safe = g.menu.filter((d) => d.safe_for_you);
  const hidden = g.menu.length - safe.length;
  const host = g.host.name.split(" ")[0];
  const following = g.state === "open" || (g.state === "placed" && !!g.order && !FINAL.has(g.order.status));

  useEffect(() => {
    if (!following) return;
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      const at = edits.current;
      api<GroupView>(`/api/group/${encodeURIComponent(g.code)}`).then(
        (v) => edits.current === at && setG(v),
        () => {},
      );
    };
    const timer = setInterval(refresh, g.state === "open" ? 10_000 : 20_000);
    return () => clearInterval(timer);
  }, [following, g.state, g.code]);

  function set(dishId: string, quantity: number) {
    setError(null);
    edits.current += 1;
    start(async () => {
      try {
        setG(await api<GroupView>(`/api/group/${encodeURIComponent(g.code)}/items`, { method: "POST", json: { dish_id: dishId, quantity } }));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't change your picks.");
        // The host may have just placed or stopped the order: show what happened.
        api<GroupView>(`/api/group/${encodeURIComponent(g.code)}`).then(setG, () => {});
      }
    });
  }

  if (g.yours) {
    const placed = g.state === "placed";
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{placed ? "You placed this group order" : g.open ? "This is your group order" : "This group order is closed"}</h1>
        <p className="mt-3 text-lg text-muted">
          {placed
            ? "Follow it on your orders page. Friends who open this link see its progress too."
            : g.open
              ? "Friends add their dishes on this page. They appear in your cart in Genie, where you review the bill and place the order."
              : "Start a new one from your cart in Genie."}
        </p>
        <Link href={placed ? "/orders" : "/genie"} className="mt-6 inline-block rounded-md bg-brand px-5 py-2.5 font-semibold text-paper hover:bg-brand-deep">
          {placed ? "See my orders" : "Open Genie"}
        </Link>
      </div>
    );
  }

  if (g.state === "stopped" || g.state === "expired") {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">{g.state === "stopped" ? `${host} stopped the group order` : "This group order link expired"}</h1>
        <p className="mt-3 text-lg text-muted">
          {g.state === "stopped"
            ? `Nothing from this link was ordered. Ask ${host} for a new link if you still want to order together.`
            : `Links work for three hours. Ask ${host} for a new one if you still want to order together.`}
        </p>
        <Link href="/genie" className="mt-6 inline-block rounded-md bg-brand px-5 py-2.5 font-semibold text-paper hover:bg-brand-deep">
          Order for myself
        </Link>
      </div>
    );
  }

  const placed = g.state === "placed";
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold sm:text-4xl">{placed ? `${host} placed the order` : `${host} is ordering from ${g.restaurant.name}`}</h1>
        <p className="mt-2 text-lg text-muted" aria-live="polite">
          {placed ? orderNews(g, host) : `Add what you'd like. It goes to ${g.host.area}, and ${host} places the order.`}
        </p>
        {placed && (
          <>
            <p className="mt-6 text-muted">
              {g.mine.length ? "What you picked is in it, listed on the ticket. " : "Nothing you picked was in it. "}
              Delivery and payment are on {host}, and only {host} can cancel it.
            </p>
            <Link href="/genie" className="mt-6 inline-block font-semibold text-brand hover:underline">
              Order something for yourself
            </Link>
          </>
        )}
        {!placed && (
          <>
            <p className="mt-1 text-sm text-muted">
              Only dishes that suit your diet and allergies are listed{hidden ? `; ${hidden} others are hidden` : ""}. {g.restaurant.availability.note}
            </p>
            {error && (
              <p role="alert" className="mt-4 rounded-md border-l-4 border-chili bg-chili-tint px-3 py-2 text-chili">
                {error}
              </p>
            )}
            <ul className="mt-6 flex flex-col">
              {safe.map((d) => {
                const n = qty(d.id);
                return (
                  <li key={d.id} className="flex items-center gap-3 border-t border-steel py-3">
                    <FoodMark type={d.veg_type} />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{d.name}</p>
                      <p className="text-sm text-muted">
                        {rupees(d.price)}, spice {d.spice_level} of 5, about {minutes(d.eta_minutes)}
                      </p>
                    </div>
                    {n === 0 ? (
                      <button type="button" disabled={pending} onClick={() => set(d.id, 1)} className="rounded-md border border-brand px-3 py-1.5 text-sm font-semibold text-brand hover:bg-brand hover:text-paper">
                        Add
                      </button>
                    ) : (
                      <div className="flex items-center gap-1" aria-label={`${d.name}: ${n}`}>
                        <button type="button" disabled={pending} onClick={() => set(d.id, n - 1)} aria-label={`One less ${d.name}`} className="size-8 rounded-md border border-ink/20 hover:border-ink/40">
                          −
                        </button>
                        <span className="w-7 text-center tabular-nums">{n}</span>
                        <button type="button" disabled={pending || n >= 20} onClick={() => set(d.id, n + 1)} aria-label={`One more ${d.name}`} className="size-8 rounded-md border border-ink/20 hover:border-ink/40">
                          +
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <aside aria-label={placed ? "The order" : "Group order so far"} className="lg:pt-2">
        <div className="lg:sticky lg:top-6">
          <Ticket>
            <TicketRow left={<span className="font-bold">TWIGGY</span>} right={placed ? "ORDERED" : "GROUP"} />
            <div className="font-bold">{g.restaurant.name}</div>
            {placed && g.order && (
              <>
                <TicketRule />
                {g.order.status === "CANCELLED" ? <p>Cancelled by {host}.</p> : <TicketSteps status={g.order.status} timeline={g.order.timeline} />}
              </>
            )}
            <TicketRule />
            <p className="font-bold">Your picks</p>
            {g.mine.length === 0 ? (
              <p className="text-[0.9rem] opacity-75">{placed ? "None." : "Nothing yet."}</p>
            ) : (
              <ul className="mt-1 flex flex-col gap-1">
                {g.mine.map((m) => (
                  <li key={m.dish_id}>
                    <TicketRow left={`${m.quantity}× ${m.name}`} right={rupees(m.price * m.quantity)} />
                  </li>
                ))}
              </ul>
            )}
            {g.mine.length > 0 && <TicketRow className="mt-1 font-bold" left="Yours" right={rupees(myTotal)} />}
            {g.others.length > 0 && (
              <>
                <TicketRule />
                <p className="font-bold">Everyone else</p>
                <ul className="mt-1 flex flex-col gap-1 text-[0.9rem]">
                  {g.others.map((o, i) => (
                    <li key={i}>
                      {o.quantity}× {o.name} <span className="opacity-70">for {o.for}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!placed && (
              <>
                <TicketRule />
                <p className="text-[0.85rem]">
                  {host} sees the bill and confirms it before anything is ordered. Delivery and payment are on {host}.
                </p>
              </>
            )}
          </Ticket>
        </div>
      </aside>
    </div>
  );
}
