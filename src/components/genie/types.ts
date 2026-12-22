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
