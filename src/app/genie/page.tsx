import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { GenieChat } from "@/components/genie/genie-chat";
import { FINAL_STATUSES } from "@/components/genie/types";
import type { Diet } from "@/domain/types";
import { getDb } from "@/db/client";
import { viewCart } from "@/server/cart";
import { createContext } from "@/server/context";
import { listOrders } from "@/server/orders";
import { getProfile, profileView } from "@/server/profiles";
import { requireUser } from "@/server/session";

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
      suggestions={suggestionsFor(ctx.now, profile.diet)}
    />
  );
}

/** Starter prompts that fit the time of day in India and the user's diet. */
function suggestionsFor(now: Date, diet: Diet): string[] {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(now));
  const biryani = diet === "nonveg" ? "Chicken biryani for two" : "Paneer biryani for two";
  const now_ = "What should I eat right now?";
  if (hour >= 5 && hour < 11) return [now_, "Idli or dosa for breakfast", "Kuch halka sa nashta chahiye", "Something quick under ₹250"];
  if (hour >= 11 && hour < 16) return [now_, "A light lunch under ₹300", biryani, "Kuch teekha chahiye, 300 ke andar"];
  if (hour >= 16 && hour < 19) return [now_, "Something crispy for chai time", "Chaat, not too spicy", "Dessert under ₹250"];
  if (hour >= 19 && hour < 23) return [now_, "Something light for dinner under ₹300", biryani, "Kuch acha sa dinner chahiye"];
  return [now_, "Late-night biryani", "Dessert under ₹250", "Kuch bhi jo jaldi aaye"];
}
