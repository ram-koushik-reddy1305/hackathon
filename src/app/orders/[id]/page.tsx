import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { LiveOrder } from "@/components/live-order";
import { isTwiggyError } from "@/domain/errors";
import { istDateTime, rupees } from "@/lib/format";
import { getDb } from "@/db/client";
import { createContext } from "@/server/context";
import { trackOrder } from "@/server/orders";
import { getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Track order" };

export default function OrderPage(props: PageProps<"/orders/[id]">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
      <Link href="/orders" className="text-[0.95rem] font-medium text-brand hover:underline">
        All orders
      </Link>
      <Suspense fallback={<p className="mt-6 text-muted">Loading the order…</p>}>
        <OrderLoader params={props.params} />
      </Suspense>
    </main>
  );
}

async function OrderLoader({ params }: { params: PageProps<"/orders/[id]">["params"] }) {
  const { id } = await params;
  const user = await requireUser(`/orders/${id}`);
  if (!(await getProfile(await getDb(), user.id))) redirect("/profile?welcome=1");
  let order;
  try {
    order = await trackOrder(await createContext(user.id), id);
  } catch (e) {
    if (isTwiggyError(e) && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const itemsTotal = order.lines.reduce((sum, l) => sum + l.line_total, 0);
  const delivery = order.total - itemsTotal;
  return (
    <div className="mt-6 grid gap-10 md:grid-cols-[24rem_minmax(0,1fr)]">
      <LiveOrder initial={order} />
      <div className="max-w-prose">
        <h1 className="text-2xl font-bold">{order.restaurant.name}</h1>
        <p className="mt-1 text-muted">
          Placed {istDateTime(order.placed_at)}, to {order.deliver_to.area}
          {order.deliver_to.line ? ` (${order.deliver_to.line})` : ""}.
        </p>
        <ul className="mt-6 flex flex-col divide-y divide-steel border-y border-steel" aria-label="What you ordered">
          {order.lines.map((l, i) => (
            <li key={i} className="flex items-baseline justify-between gap-4 py-2.5">
              <span>
                {l.quantity}× {l.name}
              </span>
              <span className="tabular-nums">{rupees(l.line_total)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 flex flex-col gap-1">
          <div className="flex justify-between text-muted">
            <dt>Delivery</dt>
            <dd className="tabular-nums">{delivery > 0 ? rupees(delivery) : "Free"}</dd>
          </div>
          <div className="flex justify-between font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{rupees(order.total)}</dd>
          </div>
        </dl>
        <p className="mt-8 text-muted">
          This page updates by itself. You can cancel until the restaurant starts preparing the food. Orders move faster than
          real life here: {order.simulation.note.toLowerCase()}
        </p>
        <p className="mt-4 text-muted">
          Questions about it?{" "}
          <Link href="/genie" className="font-medium text-brand hover:underline">
            Ask Genie
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
