import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { GenieChat } from "@/components/genie/genie-chat";
import { FINAL_STATUSES } from "@/components/genie/types";
import { getDb } from "@/db/client";
import { viewCart } from "@/server/cart";
import { createContext } from "@/server/context";
import { listOrders } from "@/server/orders";
import { getProfile, profileView } from "@/server/profiles";
import { requireUser } from "@/server/session";
import { greetingFor, suggestionsFor } from "./starters";

export const metadata: Metadata = { title: "Genie" };

export default function GeniePage() {
  return (
    <main className="flex h-[calc(100dvh-3.5rem)] min-h-0 flex-col">
      <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-6 py-6 text-muted">Opening Genie…</p>}>
        <GenieLoader />
      </Suspense>
    </main>
  );
}

async function GenieLoader() {
  const user = await requireUser("/genie");
  const profile = await getProfile(await getDb(), user.id);
  if (!profile) redirect("/profile?welcome=1");
  const ctx = await createContext(user.id);
  const [cart, recent] = await Promise.all([viewCart(ctx), listOrders(ctx, 1)]);
  const active = recent.find((o) => !FINAL_STATUSES.has(o.status)) ?? null;
  return (
    <GenieChat
      userId={user.id}
      name={profile.displayName}
      profile={profileView(profile)}
      initialCart={cart}
      initialOrder={active}
      suggestions={suggestionsFor(ctx.now, ctx.profile, ctx.catalog)}
      greeting={greetingFor(ctx.now)}
    />
  );
}
