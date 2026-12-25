import Link from "next/link";
import { Suspense } from "react";
import { currentUser } from "@/server/session";
import { Wordmark } from "./brand";
import { NavLinks, StaticNavLinks } from "./nav-links";
import { SignOutButton } from "./sign-out-button";

export function SiteHeader() {
  return (
    <header className="awning sticky top-0 z-30 border-b-2 border-marigold">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 sm:gap-6 sm:px-6">
        <Link href="/" className="text-xl" aria-label="Twiggy home">
          <Wordmark onDark />
        </Link>
        <Suspense fallback={<StaticNavLinks />}>
          <NavLinks />
        </Suspense>
        <div className="ml-auto flex items-center">
          <Suspense fallback={<span className="block h-9 w-20" />}>
            <Account />
          </Suspense>
        </div>
      </div>
    </header>
  );
}

async function Account() {
  const user = await currentUser();
  if (!user) {
    return (
      <div className="flex items-center gap-1">
        <Link href="/login" className="rounded-md px-2 py-1.5 text-[0.95rem] font-medium whitespace-nowrap text-paper hover:bg-paper/10 sm:px-3">
          Log in
        </Link>
        <Link href="/signup" className="hidden rounded-md bg-marigold px-3 py-1.5 text-[0.95rem] font-semibold text-ink hover:bg-marigold-deep sm:inline-block">
          Sign up
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1 text-[0.95rem]">
      <Link href="/profile" className="max-w-[10rem] truncate rounded-md px-3 py-1.5 font-medium text-paper hover:bg-paper/10" title="Your profile">
        {user.name.split(" ")[0]}
      </Link>
      <span className="hidden sm:inline-flex">
        <SignOutButton onDark />
      </span>
    </div>
  );
}
