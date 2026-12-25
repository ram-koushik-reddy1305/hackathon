import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { GroupPicker } from "@/components/group-picker";
import { getDb } from "@/db/client";
import { isTwiggyError } from "@/domain/errors";
import { getCatalog } from "@/server/catalog";
import { groupForGuest } from "@/server/group";
import { getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Order together" };

export default function GroupPage({ params }: PageProps<"/g/[code]">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
      <Suspense fallback={<p className="text-muted">Opening the group order…</p>}>
        <Group params={params} />
      </Suspense>
    </main>
  );
}

async function Group({ params }: { params: PageProps<"/g/[code]">["params"] }) {
  const { code } = await params;
  const user = await requireUser(`/g/${code}`);
  const db = await getDb();
  const profile = await getProfile(db, user.id);
  if (!profile) {
    return (
      <Note title="Set up your profile first" detail="Your dishes are checked against your own diet and allergies, so Twiggy needs them before you can add anything. Then open this link again.">
        <Link href="/profile?welcome=1" className="rounded-md bg-brand px-5 py-2.5 font-semibold text-paper hover:bg-brand-deep">
          Set up my profile
        </Link>
      </Note>
    );
  }
  const group = await groupForGuest(db, await getCatalog(db), code, profile, new Date()).catch((e: unknown) => {
    if (isTwiggyError(e)) return e;
    throw e;
  });
  if (isTwiggyError(group)) {
    return (
      <Note title="This link doesn't work" detail={`${group.message} Ask whoever sent it for a new one, or order for yourself.`}>
        <Link href="/genie" className="rounded-md bg-brand px-5 py-2.5 font-semibold text-paper hover:bg-brand-deep">
          Order with Genie
        </Link>
      </Note>
    );
  }
  return <GroupPicker initial={group} />;
}

function Note({ title, detail, children }: { title: string; detail: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="mt-3 text-lg text-muted">{detail}</p>
      {children && <div className="mt-6">{children}</div>}
    </div>
  );
}
