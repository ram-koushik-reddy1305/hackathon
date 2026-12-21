import type { Restaurant } from "./types";

/** India has no daylight saving, so IST is always UTC+05:30. */
const IST_OFFSET_MINUTES = 330;
const MINUTES_PER_DAY = 24 * 60;

/** Minutes since midnight, IST, for a given instant. */
export function istMinuteOfDay(now: Date): number {
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utcMinutes + IST_OFFSET_MINUTES) % MINUTES_PER_DAY;
}

export interface OpeningHours {
  open: number; // minutes since midnight
  close: number;
}

/** Parse "10:00-23:00" or "18:00-02:00". */
export function parseHours(hours: string): OpeningHours {
  const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(hours.trim());
  if (!m) throw new Error(`Bad opening hours: "${hours}"`);
  const [, h1, m1, h2, m2] = m.map(Number);
  return { open: h1 * 60 + m1, close: h2 * 60 + m2 };
}

/** Is `minute` inside the window? Handles windows that cross midnight. */
export function isWithinHours(hours: OpeningHours, minute: number): boolean {
  if (hours.open === hours.close) return true; // open 24 hours
  if (hours.open < hours.close) return minute >= hours.open && minute < hours.close;
  return minute >= hours.open || minute < hours.close; // e.g. 18:00-02:00
}

/** Minutes from `minute` until the window next opens (0 if open now). */
export function minutesUntilOpen(hours: OpeningHours, minute: number): number {
  if (isWithinHours(hours, minute)) return 0;
  return (hours.open - minute + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

export type Availability =
  /** Open right now: order for immediate delivery. */
  | { state: "open" }
  /** Inside its schedule later today/tonight: we take a scheduled order and say so before confirmation. */
  | { state: "opens_later"; opensInMinutes: number; opensAt: Date }
  /** is_open = false: the restaurant has switched off ordering for today. No orders at all. */
  | { state: "closed_today" };

/**
 * Two different kinds of "closed":
 *  - `is_open: false` is a hard stop (the dataset README: must not take orders).
 *  - Outside opening hours is "closed right now": we accept a scheduled order for
 *    the next opening time, so the platform still works at 3 AM, and the preview
 *    tells the user the delivery time before they confirm.
 */
export function availability(r: Pick<Restaurant, "isOpen" | "openHours">, now: Date): Availability {
  if (!r.isOpen) return { state: "closed_today" };
  const wait = minutesUntilOpen(parseHours(r.openHours), istMinuteOfDay(now));
  if (wait === 0) return { state: "open" };
  const opensAt = new Date(now.getTime() + wait * 60_000);
  opensAt.setUTCSeconds(0, 0);
  return { state: "opens_later", opensInMinutes: wait, opensAt };
}

/** "18:00" style label in IST for messages. */
export function formatIst(date: Date): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}
