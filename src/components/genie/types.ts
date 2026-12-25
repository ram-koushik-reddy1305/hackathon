import type { viewCart } from "@/server/cart";
import type { previewView } from "@/server/checkout";
import type { orderView } from "@/server/orders";
import type { profileView } from "@/server/profiles";

// Type-only imports: the browser gets the shapes, not the server code.
export type CartView = Awaited<ReturnType<typeof viewCart>>;
export type PreviewView = ReturnType<typeof previewView>;
export type OrderView = ReturnType<typeof orderView>;
export type ProfileView = ReturnType<typeof profileView>;

export const FINAL_STATUSES = new Set(["DELIVERED", "CANCELLED"]);

/** A cart warning that means a dish can't be ordered as it is: it no longer fits the profile. */
export const isBlocking = (w: { code: string }) => (w.code as string) === "NOT_SAFE_FOR_YOU";

/**
 * When an order from a restaurant that opens later is still waiting for it to open, the opening time.
 * Such an order stays PLACED until the kitchen opens, so the status alone says it's still waiting.
 */
export function waitingUntil(order: OrderView): string | null {
  const at = (order as { scheduled_for?: string | null }).scheduled_for;
  return order.status === "PLACED" && at ? at : null;
}
