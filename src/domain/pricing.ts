/** Orders above this need a second, explicit confirmation (brief: "asks again above ₹2,000"). */
export const HIGH_VALUE_THRESHOLD = 2000;
/** Per-line quantity limit: stops runaway "add 500 biryanis" calls. */
export const MAX_QTY_PER_ITEM = 20;
/** Menu prices include taxes and delivery is free, so the total is exactly what the user saw. */
export const DELIVERY_FEE = 0;

export interface PricedLine {
  price: number;
  quantity: number;
}

export function cartTotals(lines: readonly PricedLine[]) {
  const subtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  return { subtotal, deliveryFee: DELIVERY_FEE, total: subtotal + DELIVERY_FEE };
}

/**
 * Warnings the user must explicitly accept before an order can be placed.
 * The server issues them at preview time and place_order refuses to run
 * unless the caller echoes every one back in `acknowledge`.
 */
export type OrderWarning = "OVER_BUDGET" | "HIGH_VALUE";

export function orderWarnings(total: number, budget: number): OrderWarning[] {
  const warnings: OrderWarning[] = [];
  if (total > budget) warnings.push("OVER_BUDGET");
  if (total > HIGH_VALUE_THRESHOLD) warnings.push("HIGH_VALUE");
  return warnings;
}

export function describeWarning(w: OrderWarning, total: number, budget: number): string {
  const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  return w === "OVER_BUDGET"
    ? `This order (${rs(total)}) is over your usual budget of ${rs(budget)}.`
    : `This order (${rs(total)}) is above ${rs(HIGH_VALUE_THRESHOLD)}, so it needs a second confirmation.`;
}
