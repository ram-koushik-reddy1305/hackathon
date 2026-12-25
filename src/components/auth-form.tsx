"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { authClient } from "@/lib/auth-client";
import { DEMO_LOGIN } from "@/lib/demo";
import { cx } from "@/lib/format";

/** Only same-site paths, so ?next= can't send people elsewhere. */
function nextPath(fallback: string): string {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

const input =
  "h-11 w-full rounded-md border border-ink/20 bg-paper px-3 text-ink placeholder:text-muted/70 focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-brand/30";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  /** A full page load: the client router may hold prefetched "please log in" redirects from before. */
  function go(to: string) {
    window.location.assign(to);
  }

  function submit(form: FormData) {
    setError(null);
    start(async () => {
      const email = String(form.get("email") ?? "").trim();
      const password = String(form.get("password") ?? "");
      if (mode === "login") {
        const { error } = await authClient.signIn.email({ email, password });
        if (error) return setError(error.message ?? "Couldn't log in. Check the email and password.");
        go(nextPath("/genie"));
      } else {
        const name = String(form.get("name") ?? "").trim();
        const { error } = await authClient.signUp.email({ name, email, password });
        if (error) return setError(error.message ?? "Couldn't create the account.");
        go("/profile?welcome=1");
      }
    });
  }

  function demo() {
    setError(null);
    start(async () => {
      const { error } = await authClient.signIn.email(DEMO_LOGIN);
      if (error) return setError("The demo account isn't available right now. Try a guest account instead.");
      go(nextPath("/genie"));
    });
  }

  function guest() {
    setError(null);
    start(async () => {
      const id = crypto.randomUUID().slice(0, 8);
      const { error } = await authClient.signUp.email({
        name: "Guest",
        email: `guest-${id}@guest.twiggy.local`,
        password: crypto.randomUUID(),
      });
      if (error) return setError(error.message ?? "Couldn't start a guest session.");
      go("/profile?welcome=1");
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <form action={submit} className="flex flex-col gap-4">
        {mode === "signup" && (
          <label className="flex flex-col gap-1.5">
            <span className="font-medium">Your name</span>
            <input name="name" required autoComplete="name" maxLength={60} className={input} />
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Email</span>
          <input name="email" type="email" required autoComplete="email" className={input} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Password</span>
          <input
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            className={input}
          />
          {mode === "signup" && <span className="text-sm text-muted">At least 8 characters.</span>}
        </label>
        {error && (
          <p role="alert" className="rounded-md border-l-4 border-chili bg-chili-tint px-3 py-2 text-[0.95rem] text-chili">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="mt-1 h-11 rounded-md bg-brand px-5 font-semibold text-paper hover:bg-brand-deep disabled:opacity-60"
        >
          {pending ? "One moment…" : mode === "login" ? "Log in" : "Create account"}
        </button>
        <p className="text-[0.95rem] text-muted">
          {mode === "login" ? (
            <>
              New to Twiggy?{" "}
              <Link href="/signup" className="font-medium text-brand underline-offset-2 hover:underline">
                Create an account
              </Link>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <Link href="/login" className="font-medium text-brand underline-offset-2 hover:underline">
                Log in
              </Link>
            </>
          )}
        </p>
      </form>

      <section aria-labelledby="try-heading" className="border-t border-dashed border-ink/25 pt-6">
        <h2 id="try-heading" className="text-lg font-semibold">
          Just trying it out?
        </h2>
        <div className="mt-3 flex flex-col gap-2">
          <button type="button" onClick={demo} disabled={pending} className={cx(tryBtn)}>
            <span className="font-semibold">Use the demo account</span>
            <span className="text-sm text-muted">Asha in Bengaluru: vegetarian, allergic to peanuts, ₹600 per order. Shared by everyone who tries it</span>
          </button>
          <button type="button" onClick={guest} disabled={pending} className={cx(tryBtn)}>
            <span className="font-semibold">Start as a guest</span>
            <span className="text-sm text-muted">A fresh, private account with your own diet, allergies and city</span>
          </button>
        </div>
      </section>
    </div>
  );
}

const tryBtn =
  "flex flex-col items-start rounded-md border border-ink/15 bg-paper px-4 py-2.5 text-left hover:border-brand hover:bg-brand-tint/40 disabled:opacity-60";
