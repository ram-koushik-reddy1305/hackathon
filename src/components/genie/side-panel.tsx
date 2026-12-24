"use client";

import Link from "next/link";
import { useState } from "react";
import type { Allergen, Diet } from "@/domain/types";
import { api } from "@/lib/api";
import { ALLERGEN_LABEL, DIET_LABEL, STATUS_LABEL, cx, istTime, minutes, rupees } from "@/lib/format";
import { FoodMark, Ticket, TicketRow, TicketRule } from "../ticket";
import type { CartView, OrderView, ProfileView } from "./types";

export function ProfileStrip({ profile }: { profile: ProfileView }) {
  const avoid = [...profile.allergens.map((a) => ALLERGEN_LABEL[a as Allergen] ?? a), ...(profile.also_avoids ?? [])];
  return (
    <section aria-label="Order rules" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[0.95rem]">
          Delivering to <span className="font-semibold">{profile.deliver_to.area}</span>, {profile.city}
        </p>
        <Link href="/profile" className="shrink-0 text-sm font-medium text-leaf hover:underline">
          Edit
        </Link>
      </div>
      <ul className="flex flex-wrap gap-1.5 text-sm">
        <li className="rounded-full bg-leaf-tint px-2.5 py-0.5 text-leaf">{DIET_LABEL[profile.diet as Diet]}</li>
        {avoid.map((a) => (
          <li key={a} className="rounded-full bg-chili-tint px-2.5 py-0.5 text-chili">
            No {a.toLowerCase()}
          </li>
        ))}
        <li className="rounded-full bg-paper px-2.5 py-0.5 text-muted ring-1 ring-steel">{rupees(profile.budget_per_order)} per order</li>
      </ul>
    </section>
  );
}

export function CartTicket({ cart }: { cart: CartView | null }) {
  const empty = !cart || cart.lines.length === 0;
  return (
    <Ticket aria-label="Your cart" aria-live="polite">
      <TicketRow left={<span className="font-bold">TWIGGY</span>} right="CART" />
      {empty ? (
        <>
          <TicketRule />
          <p>Nothing here yet.</p>
          <p className="mt-1 text-[0.85rem] opacity-75">Ask Genie for something to eat and it will show up here.</p>
        </>
      ) : (
        <>
          <div className="font-bold">{cart.restaurant?.name}</div>
          {cart.restaurant?.availability && <div className="text-[0.85rem] opacity-75">{cart.restaurant.availability.note}</div>}
          <TicketRule />
          <ul className="flex flex-col gap-1.5">
            {cart.lines.map((l) => (
              <li key={`${l.dish_id}-${l.for ?? ""}`} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2">
                <span className="tabular-nums">{l.quantity}×</span>
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <FoodMark type={l.veg_type} className="translate-y-[1px]" />
                  <span>
                    {l.name}
                    {l.for && <span className="block text-[0.8rem] opacity-70">for {l.for}</span>}
                  </span>
                </span>
                <span className="tabular-nums">{rupees(l.line_total)}</span>
              </li>
            ))}
          </ul>
          <TicketRule />
          <TicketRow left="Delivery" right={cart.delivery_fee ? rupees(cart.delivery_fee) : "Free"} />
          <TicketRow left={<span className="font-bold">Total</span>} right={<span className="font-bold">{rupees(cart.total)}</span>} />
          <TicketRow
            left="Budget left"
            right={cart.budget.remaining >= 0 ? rupees(cart.budget.remaining) : <span className="text-turmeric">over by {rupees(-cart.budget.remaining)}</span>}
          />
          {cart.eta_minutes != null && <p className="mt-2">Arrives in about {minutes(cart.eta_minutes)}</p>}
          {cart.warnings.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 text-[0.85rem] text-turmeric">
              {cart.warnings.map((w) => (
                <li key={w.code}>! {w.message}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </Ticket>
  );
}

export function OrderTicket({ order, onChange }: { order: OrderView; onChange: (o: OrderView) => void }) {
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = order.timeline.filter((s) => s.done).at(-1)?.status;
  const cancelledAt = "cancelled_at" in order ? order.cancelled_at : null;
  const arrival = "arrives_at" in order ? { at: order.arrives_at, mins: order.minutes_remaining } : null;

  async function cancel() {
    setCancelling(true);
    setError(null);
    try {
      onChange(await api<OrderView>(`/api/orders/${order.order_id}/cancel`, { method: "POST", json: { reason: "Cancelled from Genie" } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't cancel.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Ticket aria-label="Your order">
      <TicketRow left={<span className="font-bold">TWIGGY</span>} right="ORDER" />
      <div className="font-bold">{order.restaurant.name}</div>
      <div className="text-[0.8rem] break-all opacity-70">{order.order_id}</div>
      <TicketRule />
      {order.status === "CANCELLED" ? (
        <p>Cancelled{cancelledAt ? ` at ${istTime(cancelledAt)}` : ""}.</p>
      ) : (
        <ol className="flex flex-col gap-1" aria-label="Order progress">
          {order.timeline.map((s) => {
            const isCurrent = s.status === current && order.status !== "DELIVERED";
            return (
              <li key={s.status} className={cx("grid grid-cols-[1rem_1fr_auto] items-baseline gap-2", !s.done && "opacity-45")}>
                <span aria-hidden className={cx(isCurrent && "text-leaf")}>
                  {s.done ? (isCurrent ? "◉" : "●") : "○"}
                </span>
                <span className={cx(isCurrent && "font-bold")}>{STATUS_LABEL[s.status] ?? s.status}</span>
                <span className="text-[0.85rem] tabular-nums">{istTime(s.at)}</span>
              </li>
            );
          })}
        </ol>
      )}
      <TicketRule />
      <TicketRow left={<span className="font-bold">Total</span>} right={<span className="font-bold">{rupees(order.total)}</span>} />
      {order.status !== "DELIVERED" && arrival && (
        <p className="mt-1">
          Arrives at {istTime(arrival.at)} ({arrival.mins} min)
        </p>
      )}
      {order.status === "DELIVERED" && <p className="mt-1">Delivered. Enjoy your meal.</p>}
      {order.can_cancel && (
        <button
          type="button"
          onClick={cancel}
          disabled={cancelling}
          className="mt-3 font-sans text-[0.9rem] font-semibold text-chili underline-offset-2 hover:underline disabled:opacity-60"
        >
          {cancelling ? "Cancelling…" : "Cancel order"}
        </button>
      )}
      {error && <p className="mt-1 text-[0.85rem] text-chili">{error}</p>}
      <p className="mt-3 text-[0.75rem] opacity-60">{order.simulation.note}</p>
    </Ticket>
  );
}
