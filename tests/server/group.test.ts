import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { profiles } from "@/db/schema";
import type { TwiggyError } from "@/domain/errors";
import type { Dish } from "@/domain/types";
import type { Ctx } from "@/server/context";
import { groupForGuest, setGuestItem } from "@/server/group";
import { ops } from "@/server/operations";
import { requireProfile } from "@/server/profiles";
import { newUser } from "../helpers";

/** An open, all-day restaurant in Bengaluru that serves both veg and non-veg dishes. */
function mixedRestaurant(ctx: Ctx) {
  for (const r of ctx.catalog.restaurants) {
    if (r.city !== "Bengaluru" || !r.isOpen || r.openHours !== "10:00-23:00") continue;
    const ds = ctx.catalog.dishesByRestaurant.get(r.id) ?? [];
    const veg = ds.find((d) => d.vegType === "veg" && d.allergens.length === 0 && d.price < 400);
    const chicken = ds.find((d) => d.vegType === "nonveg" && d.allergens.length === 0 && d.price < 400);
    if (veg && chicken) return { r, veg, chicken, ds };
  }
  throw new Error("no mixed restaurant");
}

async function namedGuest(profile: Parameters<typeof newUser>[0], name: string) {
  const ctx = await newUser(profile);
  await ctx.db.update(profiles).set({ displayName: name }).where(eq(profiles.userId, ctx.userId));
  return { ...ctx, profile: await requireProfile(ctx.db, ctx.userId) };
}

const code = (link: string) => link.split("/g/")[1];
const expectCode = async (p: Promise<unknown>, c: string) => expect(p).rejects.toMatchObject({ code: c });

describe("ordering with friends", () => {
  it("a vegetarian host can order a friend's chicken: each dish is checked against its own eater", async () => {
    const host = await newUser({ diet: "veg", city: "Bengaluru", budget: 3000 });
    const { veg, chicken } = mixedRestaurant(host);
    await ops.add_to_cart.run(host, { dish_id: veg.id, quantity: 1, replace_cart: false });
    // The host's own guardrails still hold for the host's own cart.
    await expectCode(ops.add_to_cart.run(host, { dish_id: chicken.id, quantity: 1, replace_cart: false }), "DIET_VIOLATION");

    const g = await ops.start_group_order.run(host);
    expect(g.link).toMatch(/\/g\/[A-Za-z0-9_-]{16}$/);
    const ravi = await namedGuest({ diet: "nonveg", city: "Bengaluru" }, "Ravi");
    await setGuestItem(ravi.db, ravi.catalog, code(g.link), ravi.profile, chicken.id, 2, host.now);

    const cart = await ops.view_cart.run(host);
    expect(cart.lines.find((l) => l.dish_id === chicken.id)).toMatchObject({ quantity: 2, for: "Ravi" });
    expect(cart.total).toBe(veg.price + chicken.price * 2 + cart.delivery_fee);
    expect(cart.group?.link).toBe(`/g/${code(g.link)}`);

    const preview = await ops.preview_order.run(host);
    expect(preview.lines.map((l) => l.name)).toContain(`${chicken.name}, for Ravi`);
  });

  it("checks friends' dishes against their own allergies, and only from the host's restaurant", async () => {
    const host = await newUser({ diet: "nonveg", city: "Bengaluru", budget: 3000 });
    const { r, veg, ds } = mixedRestaurant(host);
    await ops.add_to_cart.run(host, { dish_id: veg.id, quantity: 1, replace_cart: false });
    const c = code((await ops.start_group_order.run(host)).link);
    const allergic = await namedGuest({ diet: "nonveg", allergens: ["dairy"], city: "Mumbai" }, "Meera");
    const dairy = ds.find((d) => d.allergens.includes("dairy"));
    if (dairy) await expectCode(setGuestItem(allergic.db, allergic.catalog, c, allergic.profile, dairy.id, 1, host.now), "ALLERGEN_CONFLICT");
    const elsewhere = [...host.catalog.dishById.values()].find((d) => d.restaurantId !== r.id)!;
    await expectCode(setGuestItem(allergic.db, allergic.catalog, c, allergic.profile, elsewhere.id, 1, host.now), "NOT_FOUND");
    // The menu a friend sees is marked for them, with delivery to the host's address.
    const view = await groupForGuest(allergic.db, allergic.catalog, c, allergic.profile, host.now);
    if (dairy) expect(view.menu.find((d) => d.id === dairy.id)?.safe_for_you).toBe(false);
    expect(view.host.area).toBe(host.profile.address.label);
    // The host can't join their own group as a guest.
    await expectCode(setGuestItem(host.db, host.catalog, c, host.profile, veg.id, 1, host.now), "VALIDATION_ERROR");
    // Links last three hours.
    const late = new Date(host.now.getTime() + 4 * 3600_000);
    expect((await groupForGuest(allergic.db, allergic.catalog, c, allergic.profile, late)).state).toBe("expired");
    await expectCode(setGuestItem(allergic.db, allergic.catalog, c, allergic.profile, veg.id, 1, late), "GROUP_CLOSED");
  });

  it("a friend's change after the preview means a new bill and a new yes", async () => {
    const host = await newUser({ diet: "veg", city: "Bengaluru", budget: 3000 });
    const { veg, chicken } = mixedRestaurant(host);
    await ops.add_to_cart.run(host, { dish_id: veg.id, quantity: 1, replace_cart: false });
    const c = code((await ops.start_group_order.run(host)).link);
    const ravi = await namedGuest({ diet: "nonveg", city: "Bengaluru" }, "Ravi");
    await setGuestItem(ravi.db, ravi.catalog, c, ravi.profile, chicken.id, 1, host.now);

    const first = await ops.preview_order.run(host);
    await setGuestItem(ravi.db, ravi.catalog, c, ravi.profile, chicken.id, 3, host.now);
    await expectCode(ops.place_order.run(host, { confirmation_id: first.confirmation_id, acknowledge: [] }), "CART_CHANGED_SINCE_PREVIEW");

    const second = await ops.preview_order.run(host);
    const order = await ops.place_order.run(host, { confirmation_id: second.confirmation_id, acknowledge: second.warnings.map((w) => w.code as "OVER_BUDGET") });
    expect(order.lines.find((l) => l.name === `${chicken.name}, for Ravi`)?.quantity).toBe(3);

    // Placing ends the group: the link closes and the cart is empty.
    await expectCode(setGuestItem(ravi.db, ravi.catalog, c, ravi.profile, chicken.id, 1, host.now), "GROUP_CLOSED");
    expect((await ops.view_cart.run(host)).lines).toHaveLength(0);

    // Ravi's page follows the order instead of only saying "closed", and keeps what he picked.
    const after = await groupForGuest(ravi.db, ravi.catalog, c, ravi.profile, host.now, host.simSpeed);
    expect(after).toMatchObject({ state: "placed", open: false, menu: [], mine: [{ dish_id: chicken.id, quantity: 3 }] });
    expect(after.order).toMatchObject({ status: "PLACED", arrives_at: "arrives_at" in order ? order.arrives_at : "missing" });
    const later = await groupForGuest(ravi.db, ravi.catalog, c, ravi.profile, new Date(host.now.getTime() + 2 * 3600_000), host.simSpeed);
    expect(later.order?.status).toBe("DELIVERED");
  });

  it("re-checks a friend's pick at checkout if their profile changed, and the host can't edit it", async () => {
    const host = await newUser({ diet: "veg", city: "Bengaluru", budget: 3000 });
    const { veg, chicken } = mixedRestaurant(host);
    await ops.add_to_cart.run(host, { dish_id: veg.id, quantity: 1, replace_cart: false });
    const c = code((await ops.start_group_order.run(host)).link);
    const ravi = await namedGuest({ diet: "nonveg", city: "Bengaluru" }, "Ravi");
    await setGuestItem(ravi.db, ravi.catalog, c, ravi.profile, chicken.id, 1, host.now);

    const err = await ops.update_cart_item.run(host, { dish_id: chicken.id, quantity: 5 }).catch((e: TwiggyError) => e);
    expect((err as TwiggyError).message).toMatch(/Ravi's pick/);

    await ravi.db.update(profiles).set({ diet: "veg" }).where(eq(profiles.userId, ravi.userId));
    await expectCode(ops.preview_order.run(host), "DIET_VIOLATION");
  });

  it("switching restaurant or emptying the cart ends the group", async () => {
    const host = await newUser({ diet: "veg", city: "Bengaluru", budget: 3000 });
    const { veg, r } = mixedRestaurant(host);
    await ops.add_to_cart.run(host, { dish_id: veg.id, quantity: 1, replace_cart: false });
    const c = code((await ops.start_group_order.run(host)).link);
    const other = [...host.catalog.dishById.values()].find((d: Dish) => {
      const rr = host.catalog.restaurantById.get(d.restaurantId)!;
      return rr.id !== r.id && rr.city === "Bengaluru" && rr.openHours === "10:00-23:00" && d.vegType === "veg" && d.allergens.length === 0;
    })!;
    await ops.add_to_cart.run(host, { dish_id: other.id, quantity: 1, replace_cart: true });
    const ravi = await namedGuest({ diet: "nonveg", city: "Bengaluru" }, "Ravi");
    await expectCode(setGuestItem(ravi.db, ravi.catalog, c, ravi.profile, veg.id, 1, host.now), "GROUP_CLOSED");
    expect((await ops.view_cart.run(host)).group).toBeNull();
    expect(await groupForGuest(ravi.db, ravi.catalog, c, ravi.profile, host.now)).toMatchObject({ state: "stopped", order: null, mine: [] });
  });
});
