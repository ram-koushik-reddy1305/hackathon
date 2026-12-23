import type { Metadata } from "next";
import { Suspense } from "react";
import { MemoryPanel } from "@/components/memory-panel";
import { ProfileForm, type ProfileFormValues } from "@/components/profile-form";
import { getDb } from "@/db/client";
import { createContext } from "@/server/context";
import { getUsual } from "@/server/memory";
import { getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Your profile" };

export default function ProfilePage(props: PageProps<"/profile">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
      <Suspense fallback={<p className="text-muted">Loading your profile…</p>}>
        <ProfileLoader searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function ProfileLoader({ searchParams }: { searchParams: PageProps<"/profile">["searchParams"] }) {
  const user = await requireUser("/profile");
  const [{ welcome }, profile] = await Promise.all([searchParams, getDb().then((db) => getProfile(db, user.id))]);
  const initial: ProfileFormValues = profile
    ? {
        displayName: profile.displayName,
        city: profile.city,
        locality: profile.address.label,
        addressLine: profile.addressLine,
        diet: profile.diet,
        allergens: profile.allergens,
        other: profile.avoidTerms.join(", "),
        budget: profile.budget,
      }
    : {
        displayName: user.name === "Guest" ? "" : user.name,
        city: "Bengaluru",
        locality: "",
        addressLine: "",
        diet: "veg",
        allergens: [],
        other: "",
        budget: 500,
      };
  // Memory needs a profile (the usual is re-checked against it), so first-time setup skips it.
  const memory = profile ? <MemoryPanel initial={await getUsual(await createContext(user.id))} /> : undefined;
  return <ProfileForm initial={initial} welcome={welcome === "1" || !profile} memory={memory} />;
}
