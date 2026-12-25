import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Ticket, TicketRow, TicketRule } from "@/components/ticket";
import { getDb } from "@/db/client";
import { checkAuthorizeRequest } from "@/server/oauth";
import { originFromHeaders } from "@/server/origin";
import { getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Connect an app" };

/** The request's own parameters, carried through the form untouched. */
const FIELDS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "scope", "resource"];

export default function AuthorizePage({ searchParams }: PageProps<"/oauth/authorize">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <Suspense fallback={<p className="text-muted">Checking the request…</p>}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Consent({ searchParams }: { searchParams: PageProps<"/oauth/authorize">["searchParams"] }) {
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const key of FIELDS) {
    const v = raw[key];
    if (typeof v === "string") params.set(key, v);
  }
  const origin = originFromHeaders(await headers());
  const db = await getDb();
  const check = await checkAuthorizeRequest(db, params, origin);
  if (!check.ok) {
    if (check.redirectTo) redirect(check.redirectTo);
    return <Problem title="This connection can't go ahead" detail={check.description} />;
  }
  const user = await requireUser(`/oauth/authorize?${params}`);
  const req = check.request;
  const returnHost = new URL(req.redirectUri).host;

  if (!(await getProfile(db, user.id))) {
    return (
      <Problem
        title="Set up your profile first"
        detail="An app orders with your diet, allergies, city and budget, so Twiggy needs them before anything can connect. Save your profile, then connect the app again."
        action={{ href: "/profile?welcome=1", label: "Set up my profile" }}
      />
    );
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-12 lg:grid-cols-[1fr_20rem]">
      <div>
        <h1 className="text-3xl font-bold sm:text-4xl">
          Let <span className="break-words">{req.client.name}</span> order food for you?
        </h1>
        <p className="mt-3 text-lg text-muted">
          It will act on Twiggy as <strong className="text-ink">{user.name}</strong> ({user.email}). You can disconnect it any time on the
          Connect page.
        </p>
        <ul className="mt-6 flex max-w-xl flex-col gap-2.5">
          <li>Search restaurants and menus, filtered for your diet and allergies</li>
          <li>Fill and change your cart</li>
          <li>Place orders only after you confirm the bill, and above ₹2,000 confirm again</li>
          <li>Track and cancel your orders</li>
        </ul>
        <p className="mt-4 max-w-xl text-sm text-muted">It can&rsquo;t change your diet, allergies, address or password, and it never sees your password.</p>
        <form method="post" action="/api/oauth/authorize" className="mt-8 flex flex-wrap gap-3">
          {FIELDS.map((k) => {
            const v = params.get(k);
            return v === null ? null : <input key={k} type="hidden" name={k} value={v} />;
          })}
          <button name="decision" value="allow" className="rounded-md bg-brand px-5 py-2.5 font-semibold text-paper hover:bg-brand-deep">
            Allow
          </button>
          <button name="decision" value="deny" className="rounded-md border border-ink/20 bg-paper px-5 py-2.5 font-medium hover:border-ink/40">
            Don&rsquo;t allow
          </button>
        </form>
      </div>
      <aside aria-label="Connection details" className="hidden lg:block">
        <div className="max-w-[19rem] rotate-[1.2deg]">
          <Ticket>
            <TicketRow left={<span className="font-bold">TWIGGY</span>} right="CONNECT" />
            <TicketRule />
            <dl className="flex flex-col gap-2 text-[0.9rem]">
              <div>
                <dt className="opacity-65">App</dt>
                <dd className="font-bold break-words">{req.client.name}</dd>
              </div>
              <div>
                <dt className="opacity-65">Returns to</dt>
                <dd className="font-bold break-all">{returnHost}</dd>
              </div>
              <div>
                <dt className="opacity-65">Access</dt>
                <dd className="font-bold">Order food, as you</dd>
              </div>
            </dl>
            <TicketRule />
            <p className="text-[0.85rem]">Check the return address is the app you were using. If it isn&rsquo;t, don&rsquo;t allow.</p>
          </Ticket>
        </div>
      </aside>
    </div>
  );
}

function Problem({ title, detail, action }: { title: string; detail: string; action?: { href: string; label: string } }) {
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="mt-3 text-lg text-muted">{detail}</p>
      <Link href={action?.href ?? "/connect"} className="mt-6 inline-block rounded-md bg-brand px-5 py-2.5 font-semibold text-paper hover:bg-brand-deep">
        {action?.label ?? "Go to Connect"}
      </Link>
    </div>
  );
}
