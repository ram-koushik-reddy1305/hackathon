import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CopyButton } from "@/components/copy-button";
import { ConnectedApps } from "@/components/connect/connected-apps";
import { TokenManager } from "@/components/connect/token-manager";
import { getDb } from "@/db/client";
import { siteUrl } from "@/server/auth";
import { listConnectedApps } from "@/server/oauth";
import { currentUser } from "@/server/session";
import { listTokens } from "@/server/tokens";

export const metadata: Metadata = { title: "Connect an assistant" };

const TOOLS: Array<[string, string]> = [
  ["search_restaurants", "Find restaurants and dishes. Only dishes safe for you come back."],
  ["get_menu", "One restaurant's menu, each dish marked safe or not for you."],
  ["add_to_cart", "Add a dish. Refused if it breaks your diet or allergies."],
  ["update_cart_item", "Change a quantity. Zero removes the dish."],
  ["view_cart", "Items, total, budget left and delivery time."],
  ["clear_cart", "Empty the cart."],
  ["preview_order", "The final bill and a confirmation id, valid for 10 minutes."],
  ["place_order", "Places the order. Needs that confirmation id."],
  ["track_order", "Live status and arrival time."],
  ["cancel_order", "Cancel before the kitchen starts cooking."],
  ["list_orders", "Your recent orders."],
  ["get_profile", "Your diet, allergies, city and budget."],
  ["start_group_order", "Share the cart as a link; friends add their own dishes, checked against their own profiles."],
  ["suggest_dishes", "Ideas for right now, from the time of day and the weather where you are."],
  ["get_usual", "What you usually order, and tastes you asked to be remembered."],
  ["remember_preference", "Keep a taste or habit, like \u201cextra spicy\u201d."],
  ["forget_preference", "Drop one of those."],
];

export default function ConnectPage() {
  const url = `${siteUrl()}/mcp`;
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold sm:text-4xl">Connect your assistant</h1>
          <p className="mt-3 max-w-2xl text-lg text-muted">
            Twiggy is a remote MCP server. Add it to Claude, Cursor, VS Code or any MCP client and that assistant can order
            for you, with the same checks Genie gets: your diet and allergies on every search and cart, and no order without
            your yes.
          </p>

          <div className="mt-6 flex max-w-2xl flex-wrap items-center gap-2 rounded-lg bg-paper p-3 ring-1 ring-steel">
            <span className="text-sm text-muted">Server URL</span>
            <code className="min-w-0 flex-1 truncate font-semibold">{url}</code>
            <CopyButton text={url} />
          </div>
          <p className="mt-2 text-sm text-muted">Streamable HTTP. Sign in with OAuth, or send a personal token.</p>

          <section aria-labelledby="oauth-h" className="mt-10 max-w-2xl">
            <h2 id="oauth-h" className="text-xl font-semibold">
              Add Twiggy to Claude or ChatGPT
            </h2>
            <p className="mt-1 text-muted">No token to copy: the app sends you to Twiggy to log in and allow it.</p>
            <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5">
              <li>
                <strong>Claude:</strong> Settings, Connectors, Add custom connector. <strong>ChatGPT:</strong> turn on developer mode and
                create a connector.
              </li>
              <li>Paste the server URL above and connect.</li>
              <li>Log in to Twiggy if asked, check the app&rsquo;s name and return address, and choose Allow.</li>
            </ol>
            <p className="mt-2 text-sm text-muted">
              Bills and orders show up as Twiggy tickets in apps that support MCP Apps. Access lasts an hour and renews itself; disconnect
              below to end it.
            </p>
            <Suspense fallback={null}>
              <Apps />
            </Suspense>
          </section>

          <p className="mt-12 max-w-2xl font-medium">Clients configured by file (Cursor, VS Code, scripts, the eval runner) use a personal token instead:</p>
          <div className="mt-6">
            <Suspense fallback={<p className="text-muted">Loading your tokens…</p>}>
              <Tokens url={url} />
            </Suspense>
          </div>
        </div>

        <aside aria-labelledby="tools-h">
          <h2 id="tools-h" className="text-lg font-semibold">
            Tools your assistant gets
          </h2>
          <dl className="mt-3 flex flex-col gap-3">
            {TOOLS.map(([name, what]) => (
              <div key={name}>
                <dt>
                  <code className="text-[0.9rem] font-semibold text-brand">{name}</code>
                </dt>
                <dd className="text-[0.95rem] text-muted">{what}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </main>
  );
}

async function Apps() {
  const user = await currentUser();
  if (!user) return null;
  return (
    <div className="mt-5">
      <h3 className="font-semibold">Connected apps</h3>
      <ConnectedApps initialApps={await listConnectedApps(await getDb(), user.id)} />
    </div>
  );
}

async function Tokens({ url }: { url: string }) {
  const user = await currentUser();
  if (!user) {
    return (
      <div className="max-w-2xl rounded-lg border border-dashed border-ink/25 p-5">
        <p className="font-semibold">Log in to create a token</p>
        <p className="mt-1 text-muted">Tokens belong to your account, so the assistant orders with your profile and cart.</p>
        <div className="mt-3 flex gap-2">
          <Link href="/login?next=/connect" className="rounded-md bg-brand px-4 py-2 font-semibold text-paper hover:bg-brand-deep">
            Log in
          </Link>
          <Link href="/signup" className="rounded-md border border-ink/20 bg-paper px-4 py-2 font-medium hover:border-ink/40">
            Create an account
          </Link>
        </div>
      </div>
    );
  }
  const tokens = await listTokens(await getDb(), user.id);
  return (
    <TokenManager
      url={url}
      initialTokens={tokens.map((t) => ({
        ...t,
        created_at: t.created_at.toISOString(),
        last_used_at: t.last_used_at ? t.last_used_at.toISOString() : null,
      }))}
    />
  );
}
