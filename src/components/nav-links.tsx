"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/lib/format";

const LINKS = [
  { href: "/genie", label: "Genie" },
  { href: "/orders", label: "Orders" },
  { href: "/connect", label: "Connect", long: "Connect an assistant" },
  { href: "/evals", label: "Evals" },
];

function Links({ active }: { active: string | null }) {
  return (
    <nav aria-label="Main" className="flex items-center gap-0.5 text-[0.95rem]">
      {LINKS.map((l) => {
        const on = active !== null && (active === l.href || active.startsWith(`${l.href}/`));
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={on ? "page" : undefined}
            className={cx(
              "rounded-md px-2 py-1.5 font-medium whitespace-nowrap transition-colors sm:px-3",
              on ? "bg-paper/15 text-paper shadow-[inset_0_-2px_0_var(--color-marigold)]" : "text-paper/75 hover:bg-paper/10 hover:text-paper",
            )}
          >
            {l.long ? (
              <>
                <span className="md:hidden">{l.label}</span>
                <span className="hidden md:inline">{l.long}</span>
              </>
            ) : (
              l.label
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** Highlights the current section. usePathname can suspend on dynamic routes, so the header wraps this in Suspense. */
export function NavLinks() {
  return <Links active={usePathname()} />;
}

/** Same links without the highlight: the prerendered fallback. */
export function StaticNavLinks() {
  return <Links active={null} />;
}
