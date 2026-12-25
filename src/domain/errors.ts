/**
 * A small, stable error taxonomy. Every failure that an agent can cause comes
 * back as one of these codes, with a short hint telling the agent what to do
 * next. Stable codes let any MCP client (not just Genie) react correctly, and
 * let the evals count failures by type.
 */

export const ERROR_CODES = {
  UNAUTHENTICATED: { http: 401, hint: "Send a valid Twiggy token as 'Authorization: Bearer <token>'." },
  VALIDATION_ERROR: { http: 400, hint: "Fix the listed fields and try again." },
  NOT_FOUND: { http: 404, hint: "Check the id. Use search_restaurants or get_menu to find valid ids." },
  PROFILE_REQUIRED: { http: 409, hint: "The user must complete their profile (city, address, diet, allergies, budget) first." },
  USE_PROFILE: { http: 422, hint: "Diet and allergies are enforced from the profile, not from notes. Ask the user to update them on their Twiggy profile page." },

  RESTAURANT_CLOSED: { http: 409, hint: "This restaurant is closed today. Suggest an open restaurant instead." },
  DIET_VIOLATION: { http: 422, hint: "Do not add this dish. Tell the user why and offer a dish that fits their diet." },
  ALLERGEN_CONFLICT: { http: 422, hint: "Do not add this dish. Tell the user which allergen it contains and offer a safe alternative." },
  INVALID_QUANTITY: { http: 422, hint: "Quantity must be a whole number from 1 to 20 (0 removes the item)." },
  CART_EMPTY: { http: 409, hint: "Add dishes with add_to_cart before previewing an order." },
  CART_RESTAURANT_MISMATCH: { http: 409, hint: "A cart holds dishes from one restaurant. Ask the user before clearing the cart." },
  ALREADY_ON_BILL: {
    http: 409,
    hint: "The cart is kept between turns, so nothing needs adding again. If the user said yes to that bill, call place_order with its confirmation_id. To change how many they want, use update_cart_item, then preview again and show them the new bill.",
  },

  CONFIRMATION_REQUIRED: { http: 428, hint: "Call preview_order, show the preview to the user, and wait for an explicit yes." },
  CONFIRMATION_NOT_FOUND: { http: 404, hint: "Call preview_order again and show the new preview to the user." },
  CONFIRMATION_EXPIRED: { http: 410, hint: "The preview expired. Call preview_order again and re-confirm with the user." },
  CART_CHANGED_SINCE_PREVIEW: { http: 409, hint: "The cart changed after the preview. Preview again and re-confirm with the user." },
  ADDRESS_CHANGED_SINCE_PREVIEW: {
    http: 409,
    hint: "The user's delivery address changed after this bill was made. Call preview_order again and show the user the new bill (address, delivery time, total) before placing it.",
  },
  ACKNOWLEDGEMENT_REQUIRED: { http: 428, hint: "Show the listed warnings to the user, get an explicit yes for each, then call place_order with acknowledge set." },
  GROUP_CLOSED: { http: 410, hint: "Ask the host to share a new group order link." },
  RECONFIRM_REQUIRED: {
    http: 428,
    hint: "Ask the user to confirm this total once more. Only after a second yes, call place_order again with the same confirmation_id and acknowledge, plus this reconfirm_code.",
  },

  CANCEL_NOT_ALLOWED: { http: 409, hint: "Orders can be cancelled only before the restaurant starts preparing them." },
  RATE_LIMITED: { http: 429, hint: "Too many requests. Wait retry_after_s seconds, then try again." },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export class TwiggyError extends Error {
  readonly code: ErrorCode;
  readonly hint: string;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "TwiggyError";
    this.code = code;
    this.hint = ERROR_CODES[code].hint;
    this.details = details;
  }

  get httpStatus(): number {
    return ERROR_CODES[this.code].http;
  }

  toJSON() {
    return { code: this.code, message: this.message, hint: this.hint, ...(this.details ? { details: this.details } : {}) };
  }
}

export function isTwiggyError(e: unknown): e is TwiggyError {
  return e instanceof TwiggyError;
}
