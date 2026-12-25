import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FINAL_STATUSES } from "@/components/genie/types";
import { getDb } from "@/db/client";
import { STATUS_LABEL, cx, istDateTime, rupees } from "@/lib/format";
import { createContext } from "@/server/context";
import { listOrders } from "@/server/orders";
import { getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Your orders" };

export default function OrdersPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="text-3xl font-bold sm:text-4xl">Your orders</h1>
      <p className="mt-2 text-muted">Orders from Genie and from your connected assistants all land here.</p>
      <Suspense fallback={<p className="mt-8 text-muted">Loading your orders…</p>}>
        <OrderList />
      </Suspense>
    </main>
  );
}

async function OrderList() {
  const user = await requireUser("/orders");
  if (!(await getProfile(await getDb(), user.id))) redirect("/profile?welcome=1");
  const orders = await listOrders(await createContext(user.id), 30);
  if (orders.length === 0) {
    return (
      <div className="mt-8 max-w-xl rounded-lg border border-dashed border-ink/25 p-6">
        <p className="font-semibold">No orders yet</p>
        <p className="mt-1 text-muted">Ask Genie for something to eat. Your orders will show up here with live tracking.</p>
        <Link href="/genie" className="mt-4 inline-block rounded-md bg-brand px-4 py-2 font-semibold text-paper hover:bg-brand-deep">
          Order with Genie
        </Link>
      </div>
    );
  }
  return (
    <ul className="mt-8 flex max-w-3xl flex-col divide-y divide-steel rounded-lg bg-paper ring-1 ring-steel">
      {orders.map((o) => {
        const live = !FINAL_STATUSES.has(o.status);
        return (
          <li key={o.order_id}>
            <Link
              href={`/orders/${o.order_id}`}
              className="grid gap-x-6 gap-y-1.5 px-5 py-4 hover:bg-counter/60 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline"
            >
              <span className="min-w-0">
                <span className="block font-semibold">{o.restaurant.name}</span>
                <span className="line-clamp-2 text-[0.95rem] text-muted">{o.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")}</span>
              </span>
              <span className="flex items-baseline gap-4 text-[0.95rem] sm:justify-end">
                <span
                  className={cx(
                    "rounded-full px-2.5 py-0.5 text-sm",
                    live ? "bg-brand-tint text-brand" : o.status === "CANCELLED" ? "bg-chili-tint text-chili" : "bg-counter text-muted",
                  )}
                >
                  {STATUS_LABEL[o.status]}
                </span>
                <span className="tabular-nums">{rupees(o.total)}</span>
                <span className="text-muted">{istDateTime(o.placed_at)}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
