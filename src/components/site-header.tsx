import Link from "next/link";
import { Suspense } from "react";
import { currentUser } from "@/server/session";
import { Wordmark } from "./brand";
import { NavLinks, StaticNavLinks } from "./nav-links";
import { SignOutButton } from "./sign-out-button";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-steel bg-paper/95 backdrop-blur supports-[backdrop-filter]:bg-paper/85">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <Link href="/" className="text-xl" aria-label="Twiggy home">
          <Wordmark />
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
        <Link href="/login" className="rounded-md px-3 py-1.5 text-[0.95rem] font-medium text-ink hover:bg-counter">
          Log in
        </Link>
        <Link href="/signup" className="hidden rounded-md bg-leaf px-3 py-1.5 text-[0.95rem] font-semibold text-paper hover:bg-leaf-deep sm:inline-block">
          Sign up
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1 text-[0.95rem]">
      <Link href="/profile" className="max-w-[10rem] truncate rounded-md px-3 py-1.5 font-medium hover:bg-counter" title="Your profile">
        {user.name.split(" ")[0]}
      </Link>
      <span className="hidden sm:inline-flex">
        <SignOutButton />
      </span>
    </div>
  );
}
