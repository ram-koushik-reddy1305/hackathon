"use client";

import { useState } from "react";
import { cx } from "@/lib/format";

export function CopyButton({ text, label = "Copy", tone = "light", className }: { text: string; label?: string; tone?: "light" | "dark"; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {}
      }}
      className={cx(
        "rounded-md border px-2.5 py-1 text-sm font-medium",
        tone === "light" ? "border-ink/20 bg-paper text-ink hover:border-ink/40" : "border-paper/30 bg-ink text-paper hover:border-paper/60",
        className,
      )}
    >
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
  );
}
