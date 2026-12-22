import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { LiveOrder } from "@/components/live-order";
import { isTwiggyError } from "@/domain/errors";
import { getDb } from "@/db/client";
import { createContext } from "@/server/context";
import { trackOrder } from "@/server/orders";
import { getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Track order" };

export default function OrderPage(props: PageProps<"/orders/[id]">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
      <Link href="/orders" className="text-[0.95rem] font-medium text-leaf hover:underline">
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
  return (
    <div className="mt-6 grid gap-10 md:grid-cols-[24rem_minmax(0,1fr)]">
      <LiveOrder initial={order} />
      <div className="max-w-prose text-muted">
        <h1 className="text-2xl font-bold text-ink">{order.restaurant.name}</h1>
        <p className="mt-2">
          This page updates by itself. You can cancel until the restaurant starts preparing the food. Orders move faster than
          real life here: {order.simulation.note.toLowerCase()}
        </p>
        <p className="mt-4">
          Questions about it?{" "}
          <Link href="/genie" className="font-medium text-leaf hover:underline">
            Ask Genie
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
