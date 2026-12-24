"use client";

import { useEffect, useState, useTransition } from "react";
import { api } from "@/lib/api";
import { CopyButton } from "../copy-button";
import type { CartView } from "./types";

/**
 * "Order with friends" under the cart: share a link, see friends' picks arrive
 * (the cart refreshes every few seconds while shared), or stop sharing.
 */
export function GroupShare({ cart, onCart }: { cart: CartView; onCart: (c: CartView) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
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

  const url = group && typeof window !== "undefined" ? `${window.location.origin}${group.link}` : null;
  const friends = new Set(cart.lines.map((l) => l.for).filter(Boolean)).size;
  return (
    <div className="rounded-lg bg-paper p-3 ring-1 ring-steel">
      {group && url ? (
        <>
          <p className="font-semibold">Ordering with friends</p>
          <p className="mt-0.5 text-sm text-muted">
            {friends ? `${friends} ${friends === 1 ? "friend has" : "friends have"} added dishes.` : "Send this link; friends with a Twiggy account add their own dishes."}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate text-sm">{url}</code>
            <CopyButton text={url} />
          </div>
          <button type="button" onClick={stopSharing} disabled={pending} className="mt-2 text-sm font-semibold text-chili hover:underline">
            Stop sharing
          </button>
        </>
      ) : (
        <button type="button" onClick={share} disabled={pending} className="w-full text-left">
          <span className="font-semibold text-leaf">Order with friends</span>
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
