"use client";

import { OrderTicket } from "./genie/side-panel";
import type { OrderView } from "./genie/types";
import { useLiveOrder } from "./use-live-order";

/** An order ticket that updates itself over server-sent events until the order is delivered or cancelled. */
export function LiveOrder({ initial }: { initial: OrderView }) {
  const [order, setOrder] = useLiveOrder(initial);
  return <OrderTicket order={order ?? initial} onChange={setOrder} />;
}
