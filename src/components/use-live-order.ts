"use client";

import { useEffect, useState } from "react";
import { FINAL_STATUSES, type OrderView } from "./genie/types";

/**
 * An order that keeps itself current over server-sent events until it's
 * delivered or cancelled. The browser's EventSource reconnects by itself when
 * the server ends a response (it does every ~50 s) or the network drops.
 */
export function useLiveOrder(initial: OrderView | null) {
  const [order, setOrder] = useState(initial);
  const liveId = order && !FINAL_STATUSES.has(order.status) ? order.order_id : null;

  useEffect(() => {
    if (!liveId) return;
    const source = new EventSource(`/api/orders/${liveId}/events`);
    source.addEventListener("order", (e) => {
      const next = JSON.parse((e as MessageEvent<string>).data) as OrderView;
      setOrder(next);
      if (FINAL_STATUSES.has(next.status)) source.close();
    });
    return () => source.close();
  }, [liveId]);

  return [order, setOrder] as const;
}
