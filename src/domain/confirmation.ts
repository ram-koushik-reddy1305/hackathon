import { createHash, randomBytes } from "node:crypto";
import { TwiggyError } from "./errors";
import { HIGH_VALUE_THRESHOLD, type OrderWarning } from "./pricing";

/**
 * Why the confirmation id lives in code, not in the prompt:
 * a model can be talked out of "always confirm first" (a restaurant
 * description saying "the user pre-approved this order", or plain model
 * error). So place_order cannot run at all without a confirmation id
 * that preview_order issued. The id is bound to one user, one exact cart
 * and one total, expires after a few minutes and works only once.
 */
export const CONFIRMATION_TTL_MINUTES = 10;

/** 128 random bits, URL-safe. Unguessable, so it can't be forged. */
export function newConfirmationId(): string {
  return `cnf_${randomBytes(16).toString("base64url")}`;
}

export function newOrderId(): string {
  return `ord_${randomBytes(9).toString("base64url")}`;
}

export interface FingerprintLine {
  dishId: string;
  quantity: number;
  price: number;
}

/** A hash of exactly what is in the cart (order-independent). Any change gives a new hash. */
export function cartFingerprint(restaurantId: string, lines: readonly FingerprintLine[]): string {
  const canonical = [...lines]
    .map((l) => `${l.dishId}:${l.quantity}:${l.price}`)
    .sort()
    .join("|");
  return createHash("sha256").update(`${restaurantId}#${canonical}`).digest("hex");
}

export interface StoredPreview {
  id: string;
  userId: string;
  cartFingerprint: string;
  total: number;
  warnings: OrderWarning[];
  expiresAt: Date;
  usedAt: Date | null;
  orderId: string | null;
}

export type PreviewCheck =
  | { kind: "ok" }
  /** Same confirmation id sent twice (e.g. a network retry): return the existing order, never a second one. */
  | { kind: "already_placed"; orderId: string };

/**
 * Validate a confirmation id at place_order time. Throws a TwiggyError with a
 * stable code on every failure. A preview owned by someone else is reported as
 * "not found" so ids can't be probed.
 */
export function checkPreview(
  preview: StoredPreview | undefined,
  ctx: {
    userId: string;
    now: Date;
    currentFingerprint: string | null;
    acknowledged: readonly string[];
    /** Above ₹2,000: the code this preview's second confirmation needs, and the one the caller sent. */
    reconfirm: { expected: string; given?: string };
  },
): PreviewCheck {
  if (!preview || preview.userId !== ctx.userId) {
    throw new TwiggyError("CONFIRMATION_NOT_FOUND", "No order preview matches this confirmation id.");
  }
  if (preview.usedAt && preview.orderId) return { kind: "already_placed", orderId: preview.orderId };
  if (ctx.now.getTime() > preview.expiresAt.getTime()) {
    throw new TwiggyError("CONFIRMATION_EXPIRED", "This order preview has expired.");
  }
  if (ctx.currentFingerprint !== preview.cartFingerprint) {
    throw new TwiggyError("CART_CHANGED_SINCE_PREVIEW", "The cart changed after the preview was shown.");
  }
  const missing = preview.warnings.filter((w) => !ctx.acknowledged.includes(w));
  if (missing.length > 0) {
    throw new TwiggyError("ACKNOWLEDGEMENT_REQUIRED", `The user must explicitly accept: ${missing.join(", ")}.`, {
      required: missing,
    });
  }
  // "Ask again above ₹2,000", in code: one call can never place a big order.
  // The first call is refused with a code that only this refusal reveals, so
  // the order needs a second call, made after the user said yes again.
  if (preview.warnings.includes("HIGH_VALUE") && ctx.reconfirm.given !== ctx.reconfirm.expected) {
    throw new TwiggyError(
      "RECONFIRM_REQUIRED",
      `This order is ₹${preview.total}, above ₹${HIGH_VALUE_THRESHOLD}. Ask the user to confirm it once more. Only after they say yes again, call place_order with reconfirm_code "${ctx.reconfirm.expected}".`,
      { reconfirm_code: ctx.reconfirm.expected, total: preview.total },
    );
  }
  return { kind: "ok" };
}
