import type { Metadata } from "next";
import Link from "next/link";
import { Ticket, TicketRow, TicketRule } from "@/components/ticket";

export const metadata: Metadata = { title: "Page not found" };

/** For unknown URLs, and for notFound() in a page (an order id that isn't yours, say). */
export default function NotFound() {
  return (
    <main className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-12 px-4 py-14 sm:px-6 sm:py-20 md:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="max-w-xl">
        <h1 className="text-3xl font-bold sm:text-4xl">That page isn&rsquo;t on the menu</h1>
        <p className="mt-3 text-lg text-muted">The link may be old or mistyped, or it points to an order that belongs to another account.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/genie" className="inline-flex h-11 items-center rounded-md bg-brand px-5 font-semibold text-paper hover:bg-brand-deep">
            Order with Genie
          </Link>
          <Link href="/" className="inline-flex h-11 items-center rounded-md border border-ink/25 bg-paper px-5 font-medium hover:border-ink/50">
            Go to the home page
          </Link>
        </div>
      </div>
      <div aria-hidden className="hidden rotate-[1.5deg] md:block">
        <Ticket>
          <TicketRow left={<span className="font-bold">TWIGGY</span>} right="404" />
          <TicketRule />
          <TicketRow left="Page" right="not found" />
          <TicketRow left="Items" right="0" />
          <TicketRule />
          <TicketRow className="font-bold" left="Total" right="₹0" />
        </Ticket>
      </div>
    </main>
  );
}
