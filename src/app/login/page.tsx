import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";
import { Ticket, TicketRow, TicketRule } from "@/components/ticket";
import { DEMO_LOGIN } from "@/lib/demo";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <div className="grid gap-16 lg:grid-cols-[28rem_1fr]">
        <div className="max-w-md">
          <h1 className="text-3xl font-bold sm:text-4xl">Log in</h1>
          <p className="mt-2 text-muted">Genie, your orders and your assistant tokens are behind your account.</p>
          <div className="mt-8">
            <AuthForm mode="login" />
          </div>
        </div>
        <aside aria-label="Test login" className="awning-pattern hidden items-center justify-center rounded-3xl px-10 py-16 lg:flex">
          <div className="w-full max-w-[19rem] rotate-[1.5deg]">
            <Ticket>
              <TicketRow left={<span className="font-bold">TWIGGY</span>} right="TEST LOGIN" />
              <TicketRule />
              <dl className="flex flex-col gap-1.5 text-[0.9rem]">
                <div>
                  <dt className="opacity-65">Email</dt>
                  <dd className="font-bold">{DEMO_LOGIN.email}</dd>
                </div>
                <div>
                  <dt className="opacity-65">Password</dt>
                  <dd className="font-bold">{DEMO_LOGIN.password}</dd>
                </div>
              </dl>
              <TicketRule />
              <p className="text-[0.85rem]">Asha, Indiranagar, Bengaluru. Vegetarian, allergic to peanuts, ₹600 per order. Reset on every deploy.</p>
              <p className="mt-2 text-[0.85rem]">
                Everyone who tries the demo shares this account, so you may see their orders. &ldquo;Start as a guest&rdquo; gives you a
                private one.
              </p>
            </Ticket>
          </div>
        </aside>
      </div>
    </main>
  );
}
