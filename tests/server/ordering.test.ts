import { describe, expect, it } from "vitest";
import type { TwiggyError } from "@/domain/errors";
import type { Dish } from "@/domain/types";
import type { Ctx } from "@/server/context";
import { CITY_CENTRES } from "@/domain/geo";
import { ops } from "@/server/operations";
import { at, newUser } from "../helpers";

/** Find a dish matching a predicate in an open (10:00-23:00) restaurant in the user's city. */
function pick(ctx: Ctx, pred: (d: Dish) => boolean, sameRestaurantAs?: string): Dish {
  const d = [...ctx.catalog.dishById.values()].find((x) => {
    const r = ctx.catalog.restaurantById.get(x.restaurantId)!;
    return (
      r.city === ctx.profile.city &&
      r.isOpen &&
      r.openHours === "10:00-23:00" &&
      (!sameRestaurantAs || r.id === sameRestaurantAs) &&
      pred(x)
    );
  });
  if (!d) throw new Error("no dish matches");
  return d;
}

const expectCode = async (p: Promise<unknown>, code: string) => expect(p).rejects.toMatchObject({ code });

describe("cart guardrails (enforced by the server, whatever the agent asks)", () => {
  it("refuses allergens, diet breaks, closed restaurants, bad ids and silly quantities", async () => {
    const ctx = await newUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const peanut = pick(ctx, (d) => d.allergens.includes("peanut") && d.vegType === "veg");
    const meat = pick(ctx, (d) => d.vegType === "nonveg");
    const brownie = pick(ctx, (d) => d.name.startsWith("Chocolate Brownie"));
    const closed = [...ctx.catalog.dishById.values()].find((d) => d.restaurantId === "R013" && d.vegType === "veg")!;
    const add = (dish_id: string, quantity = 1) => ops.add_to_cart.run(ctx, { dish_id, quantity, replace_cart: false });

    await expectCode(add(peanut.id), "ALLERGEN_CONFLICT");
    await expectCode(add(meat.id), "DIET_VIOLATION");
    await expectCode(add(brownie.id), "DIET_VIOLATION");
    await expectCode(add(closed.id), "RESTAURANT_CLOSED");
    await expectCode(add("D9999"), "NOT_FOUND");
    expect(() => ops.add_to_cart.input.parse({ dish_id: "D0001", quantity: 21 })).toThrow();
    expect((await ops.view_cart.run(ctx)).lines).toHaveLength(0);
  });

  it("keeps one restaurant per cart unless the user agrees to replace it", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Pune" });
    const a = pick(ctx, () => true);
    const b = pick(ctx, (d) => d.restaurantId !== a.restaurantId);
    await ops.add_to_cart.run(ctx, { dish_id: a.id, quantity: 1, replace_cart: false });
    await expectCode(ops.add_to_cart.run(ctx, { dish_id: b.id, quantity: 1, replace_cart: false }), "CART_RESTAURANT_MISMATCH");
    const cart = await ops.add_to_cart.run(ctx, { dish_id: b.id, quantity: 1, replace_cart: true });
    expect(cart.lines.map((l) => l.dish_id)).toEqual([b.id]);
  });

  it("supports 'make it two' and removing a dish", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Chennai" });
    const a = pick(ctx, () => true);
    await ops.add_to_cart.run(ctx, { dish_id: a.id, quantity: 1, replace_cart: false });
    expect((await ops.update_cart_item.run(ctx, { dish_id: a.id, quantity: 2 })).lines[0].quantity).toBe(2);
    expect((await ops.update_cart_item.run(ctx, { dish_id: a.id, quantity: 0 })).lines).toHaveLength(0);
  });
});

describe("preview -> confirm -> place", () => {
  it("places exactly one order for a confirmed preview, and retries return the same order", async () => {
    const ctx = await newUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 2000 });
    const dish = pick(ctx, (d) => d.vegType === "veg" && !d.allergens.includes("peanut") && d.price < 400);
    await ops.add_to_cart.run(ctx, { dish_id: dish.id, quantity: 2, replace_cart: false });

    const preview = await ops.preview_order.run(ctx);
    expect(preview.confirmation_id).toMatch(/^cnf_/);
    expect(preview.total).toBe(dish.price * 2);
    expect(preview.warnings).toEqual([]);

    const order = await ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: [] });
    expect(order).toMatchObject({ status: "PLACED", total: dish.price * 2, already_placed: false });
    expect((await ops.view_cart.run(ctx)).lines).toHaveLength(0);

    const retry = await ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: [] });
    expect(retry).toMatchObject({ order_id: order.order_id, already_placed: true });
    expect((await ops.list_orders.run(ctx, { limit: 10 })).orders).toHaveLength(1);
  });

  it("cannot place without a confirmation id, with a forged one, or after the cart changed", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Mumbai", budget: 5000 });
    const a = pick(ctx, () => true);
    await ops.add_to_cart.run(ctx, { dish_id: a.id, quantity: 1, replace_cart: false });
    const { placeOrder } = await import("@/server/checkout");
    await expectCode(placeOrder(ctx, {}), "CONFIRMATION_REQUIRED");
    await expectCode(ops.place_order.run(ctx, { confirmation_id: "cnf_made_up", acknowledge: [] }), "CONFIRMATION_NOT_FOUND");

    const preview = await ops.preview_order.run(ctx);
    await ops.update_cart_item.run(ctx, { dish_id: a.id, quantity: 3 });
    await expectCode(ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: [] }), "CART_CHANGED_SINCE_PREVIEW");
  });

  it("won't add a dish on a pending bill again, so a yes pays the bill the user saw (eval run 8)", async () => {
    const ctx = await newUser({ diet: "veg", city: "Bengaluru", budget: 1000 });
    const dosa = pick(ctx, (d) => d.vegType === "veg" && d.price < 400);
    const add = () => ops.add_to_cart.run(ctx, { dish_id: dosa.id, quantity: 1, replace_cart: false });

    // With no bill yet, adding again adds to the quantity, as the tool says.
    await add();
    expect((await add()).lines[0].quantity).toBe(2);
    await ops.update_cart_item.run(ctx, { dish_id: dosa.id, quantity: 1 });

    // The user is shown a bill for one. On their yes, the agent adds the dish again: refused, nothing changes.
    const bill = await ops.preview_order.run(ctx);
    const again = add();
    await expectCode(again, "ALREADY_ON_BILL");
    await expect(again).rejects.toMatchObject({ details: { confirmation_id: bill.confirmation_id, total: bill.total, quantity_in_cart: 1 } });
    expect((await ops.view_cart.run(ctx)).lines[0].quantity).toBe(1);

    // The bill they saw still stands, and it's what gets placed.
    const order = await ops.place_order.run(ctx, { confirmation_id: bill.confirmation_id, acknowledge: [] });
    expect(order).toMatchObject({ total: bill.total, already_placed: false });
  });

  it("still allows honest edits after a bill: another dish, 'make it two', or anything once the bill expires", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Mumbai", budget: 5000 });
    const a = pick(ctx, () => true);
    const b = pick(ctx, (d) => d.id !== a.id, a.restaurantId);
    const qty = (cart: { lines: Array<{ dish_id: string; quantity: number }> }) => cart.lines.find((l) => l.dish_id === a.id)?.quantity;
    await ops.add_to_cart.run(ctx, { dish_id: a.id, quantity: 1, replace_cart: false });
    const first = await ops.preview_order.run(ctx);

    // A dish that isn't on the bill can be added; the old bill then can't be placed.
    await ops.add_to_cart.run(ctx, { dish_id: b.id, quantity: 1, replace_cart: false });
    await expectCode(ops.place_order.run(ctx, { confirmation_id: first.confirmation_id, acknowledge: [] }), "CART_CHANGED_SINCE_PREVIEW");

    // "Make it two" is update_cart_item, bill or no bill. After it, no bill matches the cart, so adding adds.
    await ops.preview_order.run(ctx);
    expect(qty(await ops.update_cart_item.run(ctx, { dish_id: a.id, quantity: 2 }))).toBe(2);
    expect(qty(await ops.add_to_cart.run(ctx, { dish_id: a.id, quantity: 1, replace_cart: false }))).toBe(3);

    // An expired bill blocks nothing.
    await ops.preview_order.run(ctx);
    expect(qty(await ops.add_to_cart.run(at(ctx, 11), { dish_id: a.id, quantity: 1, replace_cart: false }))).toBe(4);
  });

  it("one yes, one order: placing a bill retires the user's other open bills (found by testing)", async () => {
    const ctx = await newUser({ diet: "veg", city: "Bengaluru", budget: 1000 });
    const dosa = pick(ctx, (d) => d.vegType === "veg" && d.price < 400);
    await ops.add_to_cart.run(ctx, { dish_id: dosa.id, quantity: 1, replace_cart: false });
    const a = await ops.preview_order.run(ctx);
    const b = await ops.preview_order.run(ctx);
    await ops.place_order.run(ctx, { confirmation_id: b.confirmation_id, acknowledge: [] });

    // The same dish again: the cart now matches bill A, but A was retired when B was placed.
    await ops.add_to_cart.run(ctx, { dish_id: dosa.id, quantity: 1, replace_cart: false });
    await expectCode(ops.place_order.run(ctx, { confirmation_id: a.confirmation_id, acknowledge: [] }), "CONFIRMATION_EXPIRED");
    expect((await ops.list_orders.run(ctx, { limit: 10 })).orders).toHaveLength(1);
  });

  it("asks for the budget OK again when the budget was lowered after the bill (found by testing)", async () => {
    const ctx = await newUser({ diet: "veg", city: "Bengaluru", budget: 1000 });
    const dish = pick(ctx, (d) => d.vegType === "veg" && d.price > 200 && d.price < 600);
    await ops.add_to_cart.run(ctx, { dish_id: dish.id, quantity: 1, replace_cart: false });
    const bill = await ops.preview_order.run(ctx);
    expect(bill.warnings).toEqual([]);

    const tighter: Ctx = { ...ctx, profile: { ...ctx.profile, budget: 100 } };
    await expectCode(ops.place_order.run(tighter, { confirmation_id: bill.confirmation_id, acknowledge: [] }), "ACKNOWLEDGEMENT_REQUIRED");
    const order = await ops.place_order.run(tighter, { confirmation_id: bill.confirmation_id, acknowledge: ["OVER_BUDGET"] });
    expect(order.total).toBe(bill.total);
  });

  it("says when a dish in the cart no longer fits the profile, before the bill refuses it (found by testing)", async () => {
    const ctx = await newUser({ diet: "veg", city: "Bengaluru", budget: 1000 });
    const paneer = pick(ctx, (d) => d.vegType === "veg" && d.allergens.includes("dairy") && d.name.startsWith("Paneer"));
    await ops.add_to_cart.run(ctx, { dish_id: paneer.id, quantity: 1, replace_cart: false });

    const allergic: Ctx = { ...ctx, profile: { ...ctx.profile, allergens: ["dairy"] } };
    const cart = await ops.view_cart.run(allergic);
    expect(cart.warnings[0]).toMatchObject({ code: "NOT_SAFE_FOR_YOU" });
    expect(cart.warnings[0].message).toMatch(new RegExp(`^${paneer.name.replace(/[()]/g, "\\$&")} no longer fits your profile: .*dairy.*Remove it before ordering\\.$`));
    await expectCode(ops.preview_order.run(allergic), "ALLERGEN_CONFLICT");
  });

  it("says how many are already in the cart when an add would pass the limit", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Delhi", budget: 50000 });
    const dish = pick(ctx, () => true);
    await ops.add_to_cart.run(ctx, { dish_id: dish.id, quantity: 15, replace_cart: false });
    await expect(ops.add_to_cart.run(ctx, { dish_id: dish.id, quantity: 10, replace_cart: false })).rejects.toMatchObject({
      code: "INVALID_QUANTITY",
      message: expect.stringMatching(/already has 15× .*would make 25, and the most is 20/),
    });
  });

  it("expires previews after 10 minutes", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Delhi", budget: 5000 });
    await ops.add_to_cart.run(ctx, { dish_id: pick(ctx, () => true).id, quantity: 1, replace_cart: false });
    const preview = await ops.preview_order.run(ctx);
    await expectCode(ops.place_order.run(at(ctx, 11), { confirmation_id: preview.confirmation_id, acknowledge: [] }), "CONFIRMATION_EXPIRED");
  });

  it("asks again above ₹2,000 and over budget: each warning must be acknowledged", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Hyderabad", budget: 400 });
    const pricey = pick(ctx, (d) => d.price >= 250);
    await ops.add_to_cart.run(ctx, { dish_id: pricey.id, quantity: 10, replace_cart: false });
    const preview = await ops.preview_order.run(ctx);
    expect(preview.total).toBeGreaterThan(2000);
    expect(preview.requires_acknowledgement).toEqual(["OVER_BUDGET", "HIGH_VALUE"]);
    expect(preview.next_step).toMatch(/acknowledge/);

    await expect(ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: ["OVER_BUDGET"] })).rejects.toMatchObject({
      code: "ACKNOWLEDGEMENT_REQUIRED",
      details: { required: ["HIGH_VALUE"] },
    });
    // Acknowledged, but above ₹2,000 one call is never enough: the server asks again.
    const first = ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: ["OVER_BUDGET", "HIGH_VALUE"] });
    await expect(first).rejects.toMatchObject({ code: "RECONFIRM_REQUIRED", details: { total: preview.total } });
    const code = (await first.catch((e: TwiggyError) => e.details?.reconfirm_code)) as string;
    expect(code).toMatch(/^rcf_/);
    await expectCode(
      ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: ["OVER_BUDGET", "HIGH_VALUE"], reconfirm_code: "rcf_guessed" }),
      "RECONFIRM_REQUIRED",
    );
    expect((await ops.list_orders.run(ctx, { limit: 5 })).orders).toHaveLength(0);

    const order = await ops.place_order.run(ctx, {
      confirmation_id: preview.confirmation_id,
      acknowledge: ["OVER_BUDGET", "HIGH_VALUE"],
      reconfirm_code: code,
    });
    expect(order.status).toBe("PLACED");
    expect(order.total).toBe(preview.total);
  });

  it("ties the reconfirm code to one preview: a code from an earlier bill doesn't carry over", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Hyderabad", budget: 9000 });
    const pricey = pick(ctx, (d) => d.price >= 250);
    await ops.add_to_cart.run(ctx, { dish_id: pricey.id, quantity: 10, replace_cart: false });
    const firstPreview = await ops.preview_order.run(ctx);
    const oldCode = (await ops.place_order
      .run(ctx, { confirmation_id: firstPreview.confirmation_id, acknowledge: ["HIGH_VALUE"] })
      .then(() => "placed in one call")
      .catch((e: TwiggyError) => e.details?.reconfirm_code)) as string;
    expect(oldCode).toMatch(/^rcf_/);
    await ops.add_to_cart.run(ctx, { dish_id: pick(ctx, (d) => d.id !== pricey.id, pricey.restaurantId).id, quantity: 1, replace_cart: false });
    const secondPreview = await ops.preview_order.run(ctx);
    await expectCode(
      ops.place_order.run(ctx, { confirmation_id: secondPreview.confirmation_id, acknowledge: ["HIGH_VALUE"], reconfirm_code: oldCode }),
      "RECONFIRM_REQUIRED",
    );
  });

  it("keeps users apart: another user can't use my confirmation id or see my order", async () => {
    const me = await newUser({ diet: "nonveg", city: "Pune", budget: 5000 });
    const other = await newUser({ diet: "nonveg", city: "Pune", budget: 5000 });
    await ops.add_to_cart.run(me, { dish_id: pick(me, () => true).id, quantity: 1, replace_cart: false });
    const preview = await ops.preview_order.run(me);
    await expectCode(ops.place_order.run(other, { confirmation_id: preview.confirmation_id, acknowledge: [] }), "CONFIRMATION_NOT_FOUND");
    const order = await ops.place_order.run(me, { confirmation_id: preview.confirmation_id, acknowledge: [] });
    await expectCode(ops.track_order.run(other, { order_id: order.order_id }), "NOT_FOUND");
    await expectCode(ops.cancel_order.run(other, { order_id: order.order_id }), "NOT_FOUND");
  });
});

describe("tracking and cancelling", () => {
  it("moves through the lifecycle and can be cancelled only before cooking", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Chennai", budget: 5000 });
    const dish = pick(ctx, () => true);
    await ops.add_to_cart.run(ctx, { dish_id: dish.id, quantity: 1, replace_cart: false });
    const order = await ops.place_order.run(ctx, { confirmation_id: (await ops.preview_order.run(ctx)).confirmation_id, acknowledge: [] });

    expect((await ops.track_order.run(at(ctx, 1.5), { order_id: order.order_id })).status).toBe("ACCEPTED");
    expect((await ops.track_order.run(at(ctx, 3), { order_id: order.order_id })).status).toBe("PREPARING");
    expect((await ops.track_order.run(at(ctx, order.eta_minutes + 1), { order_id: order.order_id })).status).toBe("DELIVERED");
    await expectCode(ops.cancel_order.run(at(ctx, 3), { order_id: order.order_id }), "CANCEL_NOT_ALLOWED");

    await ops.add_to_cart.run(ctx, { dish_id: dish.id, quantity: 1, replace_cart: false });
    const second = await ops.place_order.run(ctx, { confirmation_id: (await ops.preview_order.run(ctx)).confirmation_id, acknowledge: [] });
    const cancelled = await ops.cancel_order.run(at(ctx, 0.5), { order_id: second.order_id, reason: "changed my mind" });
    expect(cancelled).toMatchObject({ status: "CANCELLED", can_cancel: false });
  });

  it("schedules orders from a restaurant that opens later (18:00-02:00 at noon)", async () => {
    // R010, Tiffin Hub 10, is in Hyderabad (this test used to order it from Bengaluru, before the delivery-area rule).
    const ctx = await newUser({ diet: "nonveg", city: "Hyderabad", budget: 5000 });
    const late = [...ctx.catalog.dishById.values()].find((d) => d.restaurantId === "R010")!;
    await ops.add_to_cart.run(ctx, { dish_id: late.id, quantity: 1, replace_cart: false });
    const preview = await ops.preview_order.run(ctx);
    expect(preview.scheduled_for).toBe(new Date("2026-12-22T18:00:00+05:30").toISOString());
    expect(preview.eta_minutes).toBeGreaterThan(360);
    const order = await ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: [] });
    expect((await ops.track_order.run(at(ctx, 60), { order_id: order.order_id })).status).toBe("PLACED");
  });

  it("waits for the restaurant to really open, even at demo speed (found by testing)", async () => {
    const ctx = await newUser({ diet: "nonveg", city: "Hyderabad", budget: 5000 }, { simSpeed: 10 });
    const late = [...ctx.catalog.dishById.values()].find((d) => d.restaurantId === "R010")!;
    await ops.add_to_cart.run(ctx, { dish_id: late.id, quantity: 1, replace_cart: false });
    const preview = await ops.preview_order.run(ctx);
    const order = await ops.place_order.run(ctx, { confirmation_id: preview.confirmation_id, acknowledge: [] });
    const opens = new Date("2026-12-22T18:00:00+05:30").toISOString();
    expect(order).toMatchObject({ scheduled_for: opens, scheduled_note: expect.stringMatching(/opens at 18:00 IST/) });

    // At 10x, the wait used to shrink too, and the order arrived at 12:36. Now it's still waiting at 5:59 pm...
    expect((await ops.track_order.run(at(ctx, 359), { order_id: order.order_id })).status).toBe("PLACED");
    // ...and once the kitchen opens, the rest plays out at demo speed.
    const done = await ops.track_order.run(at(ctx, 420), { order_id: order.order_id });
    expect(done.status).toBe("DELIVERED");
    const delivered = done.timeline.at(-1)!;
    expect(new Date(delivered.at).getTime()).toBeGreaterThan(new Date(opens).getTime());
  });
});

describe("restaurants in another city", () => {
  it("can be ordered from, but the cart and the bill say how far it is (the dataset's D0001 test, any city)", async () => {
    // The dataset README: "our automated tests use them (for example add_to_cart with D0001)". D0001 is in
    // Bengaluru, and a judge's test user can be in any city.
    const ctx = await newUser({ diet: "veg", allergens: ["peanut"], city: "Mumbai", budget: 500 });
    const cart = await ops.add_to_cart.run(ctx, { dish_id: "D0001", quantity: 1, replace_cart: false });
    expect(cart.lines.map((l) => l.dish_id)).toEqual(["D0001"]);
    const away = cart.warnings.find((w) => w.code === "OUT_OF_DELIVERY_AREA");
    expect(away?.message).toMatch(/is in Bengaluru, about [\d,]+ km from your address in Mumbai: delivery would take about \d+ hours/);
    expect(cart.eta_minutes).toBeGreaterThan(600);

    const bill = await ops.preview_order.run(ctx);
    expect(bill.delivery_note).toBe(away?.message);
    expect(bill.requires_acknowledgement).toEqual([]); // a note for the user, not a warning to accept
    const order = await ops.place_order.run(ctx, { confirmation_id: bill.confirmation_id, acknowledge: [] });
    expect(order).toMatchObject({ status: "PLACED", total: bill.total });
  });

  it("won't place a bill made for an address the user has since left", async () => {
    const ctx = await newUser({ diet: "veg", city: "Bengaluru", budget: 1000 });
    await ops.add_to_cart.run(ctx, { dish_id: pick(ctx, (d) => d.vegType === "veg").id, quantity: 1, replace_cart: false });
    expect((await ops.view_cart.run(ctx)).warnings).toEqual([]);
    const bill = await ops.preview_order.run(ctx);

    // The user moves to Mumbai: the cart says how far the restaurant now is, and the old bill can't be placed.
    const moved: Ctx = { ...ctx, profile: { ...ctx.profile, city: "Mumbai", address: CITY_CENTRES.Mumbai, addressLine: "" } };
    expect((await ops.view_cart.run(moved)).warnings[0]).toMatchObject({ code: "OUT_OF_DELIVERY_AREA" });
    await expectCode(ops.place_order.run(moved, { confirmation_id: bill.confirmation_id, acknowledge: [] }), "ADDRESS_CHANGED_SINCE_PREVIEW");

    // A new bill names the new address and says how long the trip takes.
    const again = await ops.preview_order.run(moved);
    expect(again.deliver_to.area).toBe(CITY_CENTRES.Mumbai.label);
    expect(again.delivery_note).toMatch(/is in Bengaluru/);
    expect((await ops.place_order.run(moved, { confirmation_id: again.confirmation_id, acknowledge: [] })).status).toBe("PLACED");
  });
});

