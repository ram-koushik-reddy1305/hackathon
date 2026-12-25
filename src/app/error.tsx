"use client"; // error boundaries must be client components

import Link from "next/link";
import { useEffect } from "react";

/** Shown when a page fails while rendering. API errors have their own JSON answers. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-14 sm:px-6 sm:py-20">
      <div className="max-w-xl" role="alert">
        <h1 className="text-3xl font-bold sm:text-4xl">This page didn&rsquo;t load</h1>
        <p className="mt-3 text-lg text-muted">
          Something failed on Twiggy&rsquo;s side while preparing it. Your cart and orders are safe. Try again, and if it keeps
          happening, go back to the home page.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={() => retry()} className="inline-flex h-11 items-center rounded-md bg-brand px-5 font-semibold text-paper hover:bg-brand-deep">
            Try again
          </button>
          <Link href="/" className="inline-flex h-11 items-center rounded-md border border-ink/25 bg-paper px-5 font-medium hover:border-ink/50">
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
