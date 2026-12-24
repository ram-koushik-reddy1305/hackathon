"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { api } from "@/lib/api";
import { minutes, rupees } from "@/lib/format";
import { FoodMark, Ticket, TicketRow, TicketRule } from "./ticket";
import type { VegType } from "@/domain/types";

interface MenuDish {
  id: string;
  name: string;
  price: number;
  veg_type: VegType;
  spice_level: number;
  eta_minutes: number;
  rating: number;
  safe_for_you: boolean;
  blocked_reasons?: string[];
}
export interface GroupView {
  code: string;
  open: boolean;
  yours: boolean;
  host: { name: string; area: string };
  restaurant: { id: string; name: string; cuisine: string; availability: { note: string; can_order: boolean } };
  mine: Array<{ dish_id: string; name: string; price: number; quantity: number }>;
  others: Array<{ for: string; name: string; quantity: number }>;
  menu: MenuDish[];
}

/** A friend's side of a group order: pick dishes from the host's restaurant, checked against your own profile. */
export function GroupPicker({ initial }: { initial: GroupView }) {
  const [g, setG] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const qty = (id: string) => g.mine.find((m) => m.dish_id === id)?.quantity ?? 0;
  const myTotal = g.mine.reduce((s, m) => s + m.price * m.quantity, 0);
  const safe = g.menu.filter((d) => d.safe_for_you);
  const hidden = g.menu.length - safe.length;
  const host = g.host.name.split(" ")[0];

  function set(dishId: string, quantity: number) {
    setError(null);
    start(async () => {
      try {
        setG(await api<GroupView>(`/api/group/${encodeURIComponent(g.code)}/items`, { method: "POST", json: { dish_id: dishId, quantity } }));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't change your picks.");
      }
    });
  }

  if (g.yours) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold">This is your group order</h1>
        <p className="mt-3 text-lg text-muted">Friends add their dishes on this page. You&rsquo;ll see them in your cart in Genie, where you preview and place the order.</p>
        <Link href="/genie" className="mt-6 inline-block rounded-md bg-leaf px-5 py-2.5 font-semibold text-paper hover:bg-leaf-deep">
          Open Genie
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold sm:text-4xl">
          {host} is ordering from {g.restaurant.name}
        </h1>
        <p className="mt-2 text-lg text-muted">
          {g.open
            ? `Add what you'd like. It goes to ${g.host.area}, and ${host} places the order.`
            : "This group order is closed: it was placed, stopped or it expired."}
        </p>
        {g.open && (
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
                      <button type="button" disabled={pending} onClick={() => set(d.id, 1)} className="rounded-md border border-leaf px-3 py-1.5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-paper">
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

      <aside aria-label="Group order so far" className="lg:pt-2">
        <div className="lg:sticky lg:top-6">
          <Ticket>
            <TicketRow left={<span className="font-bold">TWIGGY</span>} right="GROUP" />
            <div className="font-bold">{g.restaurant.name}</div>
            <TicketRule />
            <p className="font-bold">Your picks</p>
            {g.mine.length === 0 ? (
              <p className="text-[0.9rem] opacity-75">Nothing yet.</p>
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
            <TicketRule />
            <p className="text-[0.85rem]">
              {host} sees the bill and confirms it before anything is ordered. Delivery and payment are on {host}.
            </p>
          </Ticket>
        </div>
      </aside>
    </div>
  );
}
