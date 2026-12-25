"use client";

import { useTransition } from "react";
import { authClient } from "@/lib/auth-client";
import { cx } from "@/lib/format";
import { forgetAllConversations } from "@/lib/genie-storage";

export function SignOutButton({ onDark = false }: { onDark?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await authClient.signOut();
          forgetAllConversations();
          // Full page load so no page cached for the signed-in user survives.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- auth changed: drop every cached page
          window.location.assign("/");
        })
      }
      className={cx(
        "rounded-md px-3 py-1.5 disabled:opacity-60",
        onDark ? "text-paper/75 hover:bg-paper/10 hover:text-paper" : "text-muted hover:bg-counter hover:text-ink",
      )}
    >
      {pending ? "Logging out…" : "Log out"}
    </button>
  );
}
