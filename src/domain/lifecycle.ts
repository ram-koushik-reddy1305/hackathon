/**
 * The order-status simulator.
 *
 * Status is a pure function of time: given when an order was placed and its
 * prep and travel minutes, statusAt() says where it is now. There is no cron
 * job or background worker, so it works on serverless hosting, can't get
 * stuck, and is easy to test. SIM_SPEED compresses time for demos (10 means a
 * 40-minute delivery plays out in 4 minutes).
 */

export const ORDER_FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type FlowStatus = (typeof ORDER_FLOW)[number];
export type OrderStatus = FlowStatus | "CANCELLED";

export interface TimelineInput {
  placedAt: Date;
  /** Minutes to wait for the restaurant to open (scheduled orders), else 0. */
  waitMinutes: number;
  prepMinutes: number;
  travelMinutes: number;
  cancelledAt?: Date | null;
}

export interface TimelineStep {
  status: FlowStatus;
  /** Simulated minutes after placement (before speed-up). */
  atMinute: number;
}

/**
 * PLACED at 0, ACCEPTED 1 minute after the kitchen opens, PREPARING a minute later,
 * OUT_FOR_DELIVERY when the food is ready, DELIVERED after the ride.
 * So DELIVERED lands exactly at wait + prep + travel, matching the ETA we quoted.
 */
export function timeline(input: TimelineInput): TimelineStep[] {
  const start = input.waitMinutes;
  return [
    { status: "PLACED", atMinute: 0 },
    { status: "ACCEPTED", atMinute: start + 1 },
    { status: "PREPARING", atMinute: start + 2 },
    { status: "OUT_FOR_DELIVERY", atMinute: start + Math.max(input.prepMinutes, 3) },
    { status: "DELIVERED", atMinute: start + Math.max(input.prepMinutes, 3) + input.travelMinutes },
  ];
}

export function simulatedMinutesSince(placedAt: Date, now: Date, speed: number): number {
  return ((now.getTime() - placedAt.getTime()) / 60_000) * speed;
}

export function statusAt(input: TimelineInput, now: Date, speed: number): OrderStatus {
  if (input.cancelledAt && input.cancelledAt.getTime() <= now.getTime()) return "CANCELLED";
  const elapsed = simulatedMinutesSince(input.placedAt, now, speed);
  let current: FlowStatus = "PLACED";
  for (const step of timeline(input)) if (elapsed >= step.atMinute) current = step.status;
  return current;
}

/** Real-world time at which each step happens (or happened), for tracking UIs. */
export function timelineWithTimes(input: TimelineInput, speed: number) {
  return timeline(input).map((s) => ({
    status: s.status,
    at: new Date(input.placedAt.getTime() + (s.atMinute / speed) * 60_000),
  }));
}

/** You can cancel until the kitchen starts cooking. */
export function canCancel(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}
