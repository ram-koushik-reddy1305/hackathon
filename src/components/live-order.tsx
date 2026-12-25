"use client";

import { DeliveryMap } from "./delivery-map";
import { OrderTicket } from "./genie/side-panel";
import type { OrderView } from "./genie/types";
import { useLiveOrder } from "./use-live-order";

/** An order ticket and its map, updating themselves over server-sent events until the order is delivered or cancelled. */
export function LiveOrder({ initial }: { initial: OrderView }) {
  const [order, setOrder] = useLiveOrder(initial);
  const current = order ?? initial;
  return (
    <div className="flex flex-col gap-4">
      {current.status !== "CANCELLED" && <DeliveryMap order={current} />}
      <OrderTicket order={current} onChange={setOrder} />
    </div>
  );
}
