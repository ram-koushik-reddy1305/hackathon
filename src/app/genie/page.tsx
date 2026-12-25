import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { GenieChat } from "@/components/genie/genie-chat";
import { FINAL_STATUSES } from "@/components/genie/types";
import type { Catalog } from "@/domain/search";
import { suggestDishes } from "@/domain/suggest";
import type { DinerProfile } from "@/domain/types";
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
      suggestions={suggestionsFor(ctx.now, ctx.profile, ctx.catalog)}
      greeting={greetingFor(ctx.now)}
    />
  );
}

/** "Good morning" and so on, by the time in India. */
function greetingFor(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(now));
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : hour >= 17 && hour < 22 ? "Good evening" : "Hungry late";
}

/**
 * Starter prompts for this person, now: the time of day in India, their diet and budget, and one or two
 * dishes that are actually open, safe for them and within budget in their city right now (the same
 * ranking as suggest_dishes, without the weather).
 */
function suggestionsFor(now: Date, profile: DinerProfile, catalog: Catalog): string[] {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(now));
  const under = (n: number) => Math.min(n, profile.budget);
  const shared = profile.diet === "nonveg" ? "Chicken biryani for two" : profile.diet === "jain" ? "A Jain-friendly thali" : "Paneer biryani for two";
  const local = suggestDishes(catalog, profile, now, null, 2).suggestions.map(
    (s) => `${s.dish.name.replace(/\s*\([^)]*\)$/, "")} from ${s.restaurant.name}`,
  );
  const pick = (i: number, fallback: string) => local[i] ?? fallback;
  const now_ = "What should I eat right now?";
  if (hour >= 5 && hour < 11) return [now_, pick(0, "Idli or dosa for breakfast"), `Something quick under ₹${under(250)}`, "Kuch halka sa nashta chahiye"];
  if (hour >= 11 && hour < 16) return [now_, pick(0, `A light lunch under ₹${under(300)}`), shared, `Kuch teekha chahiye, ${under(300)} ke andar`];
  if (hour >= 16 && hour < 19) return [now_, pick(0, "Something crispy for chai time"), pick(1, "Chaat, not too spicy"), `Dessert under ₹${under(250)}`];
  if (hour >= 19 && hour < 23) return [now_, pick(0, `Something light for dinner under ₹${under(300)}`), shared, "Kuch acha sa dinner chahiye"];
  return [now_, pick(0, "Late-night biryani"), `Dessert under ₹${under(250)}`, "Kuch bhi jo jaldi aaye"];
}
