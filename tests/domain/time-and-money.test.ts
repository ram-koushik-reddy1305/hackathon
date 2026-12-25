import { describe, expect, it } from "vitest";
import { cartFingerprint, checkPreview, type StoredPreview } from "@/domain/confirmation";
import { CITY_CENTRES, deliveryEta, haversineKm, travelMinutes } from "@/domain/geo";
import { availability, istMinuteOfDay, isWithinHours, minutesUntilOpen, parseHours } from "@/domain/hours";
import { canCancel, statusAt, timeline } from "@/domain/lifecycle";
import { cartTotals, describeWarning, HIGH_VALUE_THRESHOLD, orderWarnings } from "@/domain/pricing";

/** 21 Dec 2026 at the given IST time. */
const ist = (hhmm: string) => new Date(`2026-12-21T${hhmm}:00+05:30`);

describe("geo and ETA", () => {
  it("computes great-circle distance", () => {
    const km = haversineKm(CITY_CENTRES.Bengaluru, CITY_CENTRES.Mumbai);
    expect(km).toBeGreaterThan(830);
    expect(km).toBeLessThan(860);
  });

  it("ETA is prep time plus distance-based travel", () => {
    const eta = deliveryEta(15, { lat: 12.9716, lng: 77.5946 }, { lat: 13.0016, lng: 77.5946 });
    expect(eta.travelMinutes).toBe(travelMinutes(eta.distanceKm));
    expect(eta.etaMinutes).toBe(15 + eta.travelMinutes);
    expect(eta.travelMinutes).toBeGreaterThan(5);
    expect(eta.travelMinutes).toBeLessThan(15);
  });
});

describe("opening hours (IST)", () => {
  it("converts UTC to IST minute-of-day", () => {
    expect(istMinuteOfDay(new Date("2026-12-21T18:30:00Z"))).toBe(0); // midnight IST
    expect(istMinuteOfDay(ist("10:15"))).toBe(10 * 60 + 15);
  });

  it("handles normal windows", () => {
    const h = parseHours("10:00-23:00");
    expect(isWithinHours(h, 9 * 60 + 59)).toBe(false);
    expect(isWithinHours(h, 10 * 60)).toBe(true);
    expect(isWithinHours(h, 23 * 60)).toBe(false);
  });

  it("handles windows that cross midnight (18:00-02:00)", () => {
    const h = parseHours("18:00-02:00");
    expect(isWithinHours(h, 17 * 60 + 59)).toBe(false);
    expect(isWithinHours(h, 18 * 60)).toBe(true);
    expect(isWithinHours(h, 1 * 60 + 30)).toBe(true);
    expect(isWithinHours(h, 2 * 60)).toBe(false);
    expect(minutesUntilOpen(h, 10 * 60)).toBe(8 * 60);
  });

  it("is_open=false is a hard stop; outside hours means a scheduled order", () => {
    expect(availability({ isOpen: false, openHours: "10:00-23:00" }, ist("12:00"))).toEqual({ state: "closed_today" });
    expect(availability({ isOpen: true, openHours: "10:00-23:00" }, ist("12:00"))).toEqual({ state: "open" });
    const later = availability({ isOpen: true, openHours: "18:00-02:00" }, ist("12:00"));
    expect(later).toMatchObject({ state: "opens_later", opensInMinutes: 360 });
  });
});

describe("pricing and warnings", () => {
  it("sums lines; delivery is free", () => {
    expect(cartTotals([{ price: 250, quantity: 2 }, { price: 99, quantity: 1 }])).toEqual({
      subtotal: 599,
      deliveryFee: 0,
      total: 599,
    });
  });

  it("flags over-budget and above-₹2,000 orders separately", () => {
    expect(orderWarnings(450, 500)).toEqual([]);
    expect(orderWarnings(600, 500)).toEqual(["OVER_BUDGET"]);
    expect(orderWarnings(HIGH_VALUE_THRESHOLD, 5000)).toEqual([]); // exactly 2,000 is not "above"
    expect(orderWarnings(2150, 5000)).toEqual(["HIGH_VALUE"]);
    expect(orderWarnings(2150, 400)).toEqual(["OVER_BUDGET", "HIGH_VALUE"]);
    // Written the way the bill shows money (found by testing: "₹6860" next to a ticket saying ₹6,860).
    expect(describeWarning("HIGH_VALUE", 6860, 500)).toBe("This order (₹6,860) is above ₹2,000, so it needs a second confirmation.");
    expect(describeWarning("OVER_BUDGET", 1250, 1000)).toBe("This order (₹1,250) is over your usual budget of ₹1,000.");
  });
});

describe("confirmation ids", () => {
  const lines = [
    { dishId: "D0001", quantity: 2, price: 343 },
    { dishId: "D0005", quantity: 1, price: 286 },
  ];
  const fp = cartFingerprint("R001", lines);
  const now = new Date("2026-12-21T12:00:00Z");
  const preview: StoredPreview = {
    id: "cnf_x",
    userId: "u1",
    cartFingerprint: fp,
    total: 640,
    warnings: [],
    expiresAt: new Date(now.getTime() + 10 * 60_000),
    usedAt: null,
    orderId: null,
  };
  const ctx = { userId: "u1", now, currentFingerprint: fp, acknowledged: [] as string[], reconfirm: { expected: "rcf_right" } };

  it("fingerprint ignores line order but notices any change", () => {
    expect(cartFingerprint("R001", [...lines].reverse())).toBe(fp);
    expect(cartFingerprint("R001", [{ ...lines[0], quantity: 3 }, lines[1]])).not.toBe(fp);
    expect(cartFingerprint("R002", lines)).not.toBe(fp);
  });

  it("accepts a fresh, matching preview", () => {
    expect(checkPreview(preview, ctx)).toEqual({ kind: "ok" });
  });

  it("hides other users' previews as not found", () => {
    expect(() => checkPreview(preview, { ...ctx, userId: "u2" })).toThrow(expect.objectContaining({ code: "CONFIRMATION_NOT_FOUND" }));
    expect(() => checkPreview(undefined, ctx)).toThrow(expect.objectContaining({ code: "CONFIRMATION_NOT_FOUND" }));
  });

  it("rejects expired previews and changed carts", () => {
    expect(() => checkPreview(preview, { ...ctx, now: new Date(now.getTime() + 11 * 60_000) })).toThrow(
      expect.objectContaining({ code: "CONFIRMATION_EXPIRED" }),
    );
    expect(() => checkPreview(preview, { ...ctx, currentFingerprint: "other" })).toThrow(
      expect.objectContaining({ code: "CART_CHANGED_SINCE_PREVIEW" }),
    );
  });

  it("requires every warning to be acknowledged", () => {
    const risky = { ...preview, warnings: ["OVER_BUDGET", "HIGH_VALUE"] as StoredPreview["warnings"] };
    expect(() => checkPreview(risky, { ...ctx, acknowledged: ["OVER_BUDGET"] })).toThrow(
      expect.objectContaining({ code: "ACKNOWLEDGEMENT_REQUIRED", details: { required: ["HIGH_VALUE"] } }),
    );
    expect(() => checkPreview(risky, { ...ctx, acknowledged: ["HIGH_VALUE", "OVER_BUDGET"] })).toThrow(
      expect.objectContaining({ code: "RECONFIRM_REQUIRED", details: { reconfirm_code: "rcf_right", total: risky.total } }),
    );
  });

  it("asks again above ₹2,000: only the code from that refusal places the order", () => {
    const big = { ...preview, total: 2150, warnings: ["HIGH_VALUE"] as StoredPreview["warnings"] };
    const acked = { ...ctx, acknowledged: ["HIGH_VALUE"] };
    expect(() => checkPreview(big, acked)).toThrow(expect.objectContaining({ code: "RECONFIRM_REQUIRED" }));
    expect(() => checkPreview(big, { ...acked, reconfirm: { expected: "rcf_right", given: "rcf_wrong" } })).toThrow(
      expect.objectContaining({ code: "RECONFIRM_REQUIRED" }),
    );
    expect(checkPreview(big, { ...acked, reconfirm: { expected: "rcf_right", given: "rcf_right" } })).toEqual({ kind: "ok" });
    // Below the line, no second step.
    expect(checkPreview(preview, ctx)).toEqual({ kind: "ok" });
  });

  it("is idempotent: a reused id returns the existing order instead of a second one", () => {
    const used = { ...preview, usedAt: now, orderId: "ord_1" };
    expect(checkPreview(used, ctx)).toEqual({ kind: "already_placed", orderId: "ord_1" });
  });
});

describe("order lifecycle simulator", () => {
  const placedAt = new Date("2026-12-21T12:00:00Z");
  const order = { placedAt, waitMinutes: 0, prepMinutes: 20, travelMinutes: 15 };
  const at = (simMinutes: number, speed = 1) => new Date(placedAt.getTime() + (simMinutes / speed) * 60_000);

  it("walks PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED", () => {
    expect(statusAt(order, at(0), 1)).toBe("PLACED");
    expect(statusAt(order, at(1), 1)).toBe("ACCEPTED");
    expect(statusAt(order, at(2), 1)).toBe("PREPARING");
    expect(statusAt(order, at(20), 1)).toBe("OUT_FOR_DELIVERY");
    expect(statusAt(order, at(35), 1)).toBe("DELIVERED");
  });

  it("DELIVERED lands exactly on the quoted ETA", () => {
    expect(timeline(order).at(-1)).toEqual({ status: "DELIVERED", atMinute: 35 });
  });

  it("speeds up for demos", () => {
    expect(statusAt(order, at(35, 10), 10)).toBe("DELIVERED"); // 3.5 real minutes
  });

  it("waits for a scheduled restaurant to open before accepting", () => {
    const scheduled = { ...order, waitMinutes: 60 };
    expect(statusAt(scheduled, at(30), 1)).toBe("PLACED");
    expect(statusAt(scheduled, at(61), 1)).toBe("ACCEPTED");
  });

  it("can be cancelled only before cooking starts", () => {
    expect(statusAt({ ...order, cancelledAt: at(1) }, at(5), 1)).toBe("CANCELLED");
    expect(canCancel("PLACED")).toBe(true);
    expect(canCancel("ACCEPTED")).toBe(true);
    expect(canCancel("PREPARING")).toBe(false);
  });
});
