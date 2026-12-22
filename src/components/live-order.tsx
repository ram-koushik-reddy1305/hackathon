"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { OrderTicket } from "./genie/side-panel";
import { FINAL_STATUSES, type OrderView } from "./genie/types";

/** An order ticket that keeps itself up to date until the order is delivered or cancelled. */
export function LiveOrder({ initial }: { initial: OrderView }) {
  const [order, setOrder] = useState(initial);
  const live = !FINAL_STATUSES.has(order.status);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      api<OrderView>(`/api/orders/${initial.order_id}`).then(setOrder).catch(() => {});
    }, 4000);
    return () => clearInterval(t);
  }, [live, initial.order_id]);
  return <OrderTicket order={order} onChange={setOrder} />;
}
