import type { Allergen, Diet } from "@/domain/types";

/** ₹1,23,456 with Indian digit grouping. */
export function rupees(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export function minutes(n: number): string {
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/** "8:42 pm", always in India time. */
export function istTime(iso: string | Date): string {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/** "22 Dec, 8:42 pm" in India time. */
export function istDateTime(iso: string | Date): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  return `${day}, ${istTime(d)}`;
}

export const DIET_LABEL: Record<Diet, string> = {
  veg: "Vegetarian",
  eggetarian: "Eggetarian",
  jain: "Jain",
  nonveg: "Non-vegetarian",
};

export const DIET_HINT: Record<Diet, string> = {
  veg: "No meat, fish or egg.",
  eggetarian: "Vegetarian, plus egg.",
  jain: "Vegetarian, and only dishes marked Jain-friendly.",
  nonveg: "Everything on the menu.",
};

export const ALLERGEN_LABEL: Record<Allergen, string> = {
  dairy: "Dairy",
  gluten: "Gluten",
  soy: "Soy",
  peanut: "Peanuts",
  tree_nut: "Tree nuts",
  egg: "Egg",
  shellfish: "Shellfish",
};

export const STATUS_LABEL: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
