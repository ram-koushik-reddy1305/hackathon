"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { api } from "@/lib/api";
import { CopyButton } from "../copy-button";
import type { CartView } from "./types";

const noSubscribe = () => () => {};

/** This site's origin in the browser; null on the server and while hydrating, so both render the same thing first. */
function useOrigin(): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => null,
  );
}

/**
 * "Order with friends" under the cart: share a link, see friends' picks arrive
 * (the cart refreshes every few seconds while shared), review the bill for
 * everyone, or stop sharing.
 */
export function GroupShare({
  cart,
  onCart,
  onReviewBill,
  busy,
}: {
  cart: CartView;
  onCart: (c: CartView) => void;
  /** Asks Genie for the bill, which covers everyone's dishes. */
  onReviewBill: () => void;
  /** Genie is replying: the bill can wait. */
  busy: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const origin = useOrigin();
  const group = cart.group;

  useEffect(() => {
    if (!group) return;
    const timer = setInterval(() => {
      api<CartView>("/api/cart").then(onCart, () => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [group, onCart]);

  if (!cart.restaurant) return null;

  function share() {
    setError(null);
    start(async () => {
      try {
        await api("/api/group", { method: "POST" });
        onCart(await api<CartView>("/api/cart"));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't share the cart.");
      }
    });
  }
  function stopSharing() {
    setError(null);
    start(async () => {
      try {
        onCart(await api<CartView>("/api/group", { method: "DELETE" }));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't stop sharing.");
      }
    });
  }

  // The box depends only on the cart, never on the browser, so the server and the first client render agree
  // (no hydration error); the link gets the site's address once the browser is in charge.
  const url = group ? `${origin ?? ""}${group.link}` : null;
  const friends = new Set(cart.lines.map((l) => l.for).filter(Boolean)).size;
  return (
    <div className="rounded-lg bg-paper p-3 ring-1 ring-steel">
      {group && url ? (
        <>
          <p className="font-semibold">Ordering with friends</p>
          <p className="mt-0.5 text-sm text-muted">
            {friends
              ? `${friends} ${friends === 1 ? "friend has" : "friends have"} added dishes. When everyone's in, review the bill and place the order.`
              : "Send this link; friends with a Twiggy account add their own dishes."}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate text-sm">{url}</code>
            <CopyButton text={url} />
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onReviewBill}
              disabled={busy}
              className="rounded-md bg-brand px-3.5 py-2 text-sm font-semibold text-paper hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-60"
            >
              Review the bill
            </button>
            <button type="button" onClick={stopSharing} disabled={pending} className="text-sm font-semibold text-chili hover:underline">
              Stop sharing
            </button>
          </div>
        </>
      ) : (
        <button type="button" onClick={share} disabled={pending} className="w-full text-left">
          <span className="font-semibold text-brand">Order with friends</span>
          <span className="block text-sm text-muted">Share a link so friends add their own dishes from {cart.restaurant.name}.</span>
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-chili">
          {error}
        </p>
      )}
    </div>
  );
}
