import type { ComponentProps, ReactNode } from "react";
import type { VegType } from "@/domain/types";
import { STATUS_LABEL, cx, istTime } from "@/lib/format";

/** A thermal KOT ticket with torn edges. */
export function Ticket({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className="ticket-shadow">
      <div className={cx("ticket", className)} {...rest}>
        {children}
      </div>
    </div>
  );
}

export function TicketRule() {
  return <div className="ticket-rule" aria-hidden />;
}

export function TicketRow({ left, right, className }: { left: ReactNode; right: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-baseline justify-between gap-3 tabular-nums", className)}>
      <span className="min-w-0">{left}</span>
      <span className="shrink-0">{right}</span>
    </div>
  );
}

/** An order's progress printed on a ticket: steps done are filled in, the current one is marked. */
export function TicketSteps({ status, timeline }: { status: string; timeline: Array<{ status: string; at: string; done: boolean }> }) {
  const current = timeline.filter((s) => s.done).at(-1)?.status;
  return (
    <ol className="flex flex-col gap-1" aria-label="Order progress">
      {timeline.map((s) => {
        const isCurrent = s.status === current && status !== "DELIVERED";
        return (
          <li key={s.status} className={cx("grid grid-cols-[1rem_1fr_auto] items-baseline gap-2", !s.done && "opacity-45")}>
            <span aria-hidden className={cx(isCurrent && "text-brand")}>
              {s.done ? (isCurrent ? "◉" : "●") : "○"}
            </span>
            <span className={cx(isCurrent && "font-bold")}>{STATUS_LABEL[s.status] ?? s.status}</span>
            <span className="text-[0.85rem] tabular-nums">{istTime(s.at)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Violet rubber-stamp ink. `fresh` plays the stamp-down motion once. */
/** Petal colours for the burst around a fresh stamp: marigold, rani and a pale marigold. */
const PETALS = ["var(--color-marigold)", "var(--color-stamp)", "#ffd27a"];

export function Stamp({ title = "CONFIRMED", sub, fresh, className }: { title?: string; sub?: string; fresh?: boolean; className?: string }) {
  return (
    <div className={cx("inline-block", className)}>
      <div className="relative">
        <div className="stamp" data-fresh={fresh ? "" : undefined} role="img" aria-label={sub ? `${title}, ${sub}` : title}>
          <span className="text-[1.85rem]">{title}</span>
          {sub && <span className="text-[0.75rem] font-bold tracking-[0.16em]">{sub}</span>}
        </div>
        {/* An order just confirmed: a handful of marigold and rani petals as the stamp lands. */}
        {fresh && (
          <span className="petals" aria-hidden>
            {Array.from({ length: 14 }, (_, i) => (
              <i
                key={i}
                style={
                  {
                    "--a": `${i * (360 / 14)}deg`,
                    "--d": `${46 + (i % 3) * 16}px`,
                    "--spin": `${i % 2 ? 140 : -140}deg`,
                    "--petal": PETALS[i % 3],
                  } as React.CSSProperties
                }
              />
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

/** The square veg / non-veg mark printed on Indian food labels. */
export function FoodMark({ type, className }: { type: VegType; className?: string }) {
  const color = type === "veg" ? "var(--color-sprout)" : type === "nonveg" ? "var(--color-nonveg)" : "var(--color-turmeric)";
  const label = type === "veg" ? "Vegetarian" : type === "nonveg" ? "Non-vegetarian" : "Contains egg";
  return (
    <svg viewBox="0 0 14 14" width="13" height="13" role="img" aria-label={label} className={cx("inline-block shrink-0", className)}>
      <title>{label}</title>
      <rect x="0.75" y="0.75" width="12.5" height="12.5" rx="1.5" fill="none" stroke={color} strokeWidth="1.5" />
      {type === "nonveg" ? <path d="M7 3.5 10.5 9.8H3.5Z" fill={color} /> : <circle cx="7" cy="7" r="3.1" fill={color} />}
    </svg>
  );
}

/** SVG filter that roughens stamp ink. Rendered once in the root layout. */
export function InkFilter() {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      <filter id="stamp-ink" x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" result="noise" />
        <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.4 2.6" result="speckle" />
        <feComposite in="SourceGraphic" in2="speckle" operator="in" result="inked" />
        <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="1" seed="3" result="warp" />
        <feDisplacementMap in="inked" in2="warp" scale="2" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}
