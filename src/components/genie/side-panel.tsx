"use client";

import Link from "next/link";
import { useState, type KeyboardEvent } from "react";
import type { Allergen, Diet } from "@/domain/types";
import { api } from "@/lib/api";
import { ALLERGEN_LABEL, DIET_LABEL, cx, istTime, minutes, rupees } from "@/lib/format";
import { FoodMark, Ticket, TicketRow, TicketRule, TicketSteps } from "../ticket";
import { isBlocking, waitingUntil, type CartView, type OrderView, type ProfileView } from "./types";

/**
 * A button for something that can't be undone (cancel an order, empty the cart) that asks first, right
 * where it was: one tap shows the question, the second tap does it. No pop-up, and "Keep it" is the
 * button that gets focus.
 */
export function ConfirmAction({
  label,
  question,
  confirmLabel,
  busyLabel,
  onConfirm,
  className,
}: {
  label: string;
  question: string;
  confirmLabel: string;
  busyLabel: string;
  onConfirm: () => Promise<void>;
  className?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const target = "inline-flex min-h-11 items-center rounded-md px-3 font-sans text-[0.9rem] font-semibold";

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={cx(target, "-mx-3 text-chili underline-offset-2 hover:underline", className)}>
        {label}
      </button>
    );
  }
  async function confirm() {
    setWorking(true);
    try {
      await onConfirm();
    } finally {
      setWorking(false);
      setAsking(false);
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") setAsking(false);
  };
  return (
    <div role="group" aria-label={question} onKeyDown={onKeyDown} className={cx("mt-1 flex flex-col gap-2 font-sans", className)}>
      <p className="text-[0.9rem] font-semibold">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={confirm} disabled={working} className={cx(target, "bg-chili text-paper hover:bg-chili/90 disabled:opacity-60")}>
          {working ? busyLabel : confirmLabel}
        </button>
        <button
          type="button"
          autoFocus
          onClick={() => setAsking(false)}
          disabled={working}
          className={cx(target, "border border-ink/20 bg-paper text-ink hover:border-ink/40")}
        >
          Keep it
        </button>
      </div>
    </div>
  );
}

/** Cart warnings: a dish that no longer fits the profile in crimson, the rest (budget, distance) in turmeric. */
export function CartWarnings({ warnings, className }: { warnings: CartView["warnings"]; className?: string }) {
  if (!warnings.length) return null;
  return (
    <ul className={cx("flex flex-col gap-1 text-[0.85rem]", className)}>
      {warnings.map((w, i) => (
        <li key={`${w.code}-${i}`} className={isBlocking(w) ? "font-semibold text-chili" : "text-turmeric"}>
          ! {w.message}
        </li>
      ))}
    </ul>
  );
}

export function ProfileStrip({ profile }: { profile: ProfileView }) {
  const avoid = [...profile.allergens.map((a) => ALLERGEN_LABEL[a as Allergen] ?? a), ...(profile.also_avoids ?? [])];
  return (
    <section aria-label="Order rules" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[0.95rem]">
          Delivering to <span className="font-semibold">{profile.deliver_to.area}</span>, {profile.city}
        </p>
        <Link href="/profile" className="shrink-0 text-sm font-medium text-brand hover:underline">
          Edit
        </Link>
      </div>
      <ul className="flex flex-wrap gap-1.5 text-sm">
        <li className="rounded-full bg-brand-tint px-2.5 py-0.5 text-brand">{DIET_LABEL[profile.diet as Diet]}</li>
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

/**
 * The cart. With an order on its way above it, it's titled "Not ordered yet", so the two tickets
 * can't be mistaken for two orders: a bill that was never confirmed leaves its dishes here.
 */
export function CartTicket({ cart, besideOrder = false, onEmpty }: { cart: CartView | null; besideOrder?: boolean; onEmpty?: (c: CartView) => void }) {
  const empty = !cart || cart.lines.length === 0;
  const [error, setError] = useState<string | null>(null);

  async function emptyCart() {
    setError(null);
    try {
      await api("/api/cart", { method: "DELETE" });
      onEmpty?.(await api<CartView>("/api/cart"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't empty the cart.");
    }
  }

  return (
    <Ticket aria-label={besideOrder ? "Your cart, not ordered yet" : "Your cart"} aria-live="polite">
      <TicketRow left={<span className="font-bold">TWIGGY</span>} right={besideOrder && !empty ? "NOT ORDERED YET" : "CART"} />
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
          <CartWarnings warnings={cart.warnings} className="mt-2" />
          {besideOrder && <p className="mt-2 text-[0.85rem] opacity-75">These dishes aren&rsquo;t ordered. Ask Genie for the bill to order them, or empty the cart.</p>}
          {onEmpty && (
            <ConfirmAction
              label="Empty cart"
              question={cart.group ? "Empty the cart? This also ends the group order for your friends." : "Empty the cart?"}
              confirmLabel="Yes, empty it"
              busyLabel="Emptying…"
              onConfirm={emptyCart}
              className="mt-2"
            />
          )}
          {error && <p className="mt-1 text-[0.85rem] text-chili">{error}</p>}
        </>
      )}
    </Ticket>
  );
}

export function OrderTicket({ order, onChange, onCancelled }: { order: OrderView; onChange: (o: OrderView) => void; onCancelled?: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const cancelledAt = "cancelled_at" in order ? order.cancelled_at : null;
  const arrival = "arrives_at" in order ? { at: order.arrives_at, mins: order.minutes_remaining } : null;
  const opensAt = waitingUntil(order);

  async function cancel() {
    setError(null);
    try {
      const next = await api<OrderView>(`/api/orders/${order.order_id}/cancel`, { method: "POST", json: { reason: "Cancelled from Genie" } });
      onChange(next);
      if (next.status === "CANCELLED") onCancelled?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't cancel.");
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
        <TicketSteps status={order.status} timeline={order.timeline} />
      )}
      <TicketRule />
      <TicketRow left={<span className="font-bold">Total</span>} right={<span className="font-bold">{rupees(order.total)}</span>} />
      {opensAt && <p className="mt-1">Waiting for {order.restaurant.name} to open at {istTime(opensAt)}. The kitchen starts then.</p>}
      {order.status !== "DELIVERED" && arrival && (
        <p className="mt-1">
          Arrives at {istTime(arrival.at)} ({arrival.mins} min)
        </p>
      )}
      {order.status === "DELIVERED" && <p className="mt-1">Delivered. Enjoy your meal.</p>}
      {order.can_cancel && (
        <>
          <p className="mt-2 text-[0.8rem] opacity-70">You can cancel until the restaurant starts preparing it.</p>
          <ConfirmAction label="Cancel order" question="Cancel this order?" confirmLabel="Yes, cancel" busyLabel="Cancelling…" onConfirm={cancel} />
        </>
      )}
      {error && <p className="mt-1 text-[0.85rem] text-chili">{error}</p>}
      <p className="mt-3 text-[0.75rem] opacity-60">{order.simulation.note}</p>
    </Ticket>
  );
}
