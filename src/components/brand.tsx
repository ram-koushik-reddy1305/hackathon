import { cx } from "@/lib/format";

/** A curry-leaf sprig: Twiggy's mark. */
export function Sprig({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cx("shrink-0", className)}>
      <path d="M6.5 21.5c1.6-4.2 4.3-8.8 9.6-13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M11.9 13.2c-3.7.5-6.3-1.4-6.9-5.1 3.7-.5 6.3 1.4 6.9 5.1Z" fill="currentColor" />
      <path d="M15.4 9.2c.1-3.6 2.4-5.9 6.1-6.2-.1 3.7-2.5 6.1-6.1 6.2Z" fill="currentColor" />
      <path d="M13.6 16.3c3.4 1.4 6.4.4 7.9-3-3.4-1.4-6.4-.4-7.9 3Z" fill="currentColor" opacity="0.75" />
    </svg>
  );
}

/** On small screens only the sprig shows; the name stays available to screen readers. `onDark` is for the green awning. */
export function Wordmark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 font-bold", onDark ? "text-paper" : "text-brand", className)}>
      <Sprig className={cx("size-[1.3em] sm:size-[1.15em]", onDark && "text-marigold")} />
      <span className="sr-only tracking-[-0.01em] sm:not-sr-only">Twiggy</span>
    </span>
  );
}
