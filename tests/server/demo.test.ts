import { describe, expect, it } from "vitest";
import { setDbForTests } from "@/db/client";
import { preferences } from "@/db/schema";
import { DEMO_LOGIN } from "@/lib/demo";
import { listPreferences } from "@/server/memory";
import { getProfile, requireProfile, saveProfile } from "@/server/profiles";
import { ensureDemoAccount, resetDemoOnSignIn } from "@/server/users";
import { loadCatalog } from "@/server/catalog";
import { ops } from "@/server/operations";
import { newUser, NOON_IST, testDb } from "../helpers";

describe("demo account", () => {
  it("is created once, logs in through Better Auth, and gets its profile reset on every deploy", async () => {
    const db = await testDb();
    setDbForTests(db);

    expect(await ensureDemoAccount(db)).toBe("created");
    const { POST } = await import("@/app/api/auth/[...all]/route");
    const signIn = (password: string) =>
      POST(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({ email: DEMO_LOGIN.email, password }),
        }),
      );

    const ok = await signIn(DEMO_LOGIN.password);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/session_token/);
    expect((await signIn("wrong-password")).status).toBe(401);

    // Someone changes the shared profile; the next deploy puts it back.
    const { user } = (await ok.json()) as { user: { id: string } };
    await saveProfile(db, user.id, { displayName: "Changed", city: "Pune", diet: "nonveg", allergens: [], budget: 5000 });
    await db.insert(preferences).values({ id: "prf_test", userId: user.id, note: "left by the last judge" });
    expect(await ensureDemoAccount(db)).toBe("reset");
    const p = await getProfile(db, user.id);
    expect(p).toMatchObject({ displayName: "Asha", city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 600 });
    expect(await listPreferences(db, user.id)).toEqual([]);
  });

  it("starts every sign-in as the README describes it: the account is shared (found by testing)", async () => {
    const db = await testDb();
    setDbForTests(db);
    await ensureDemoAccount(db);
    const { POST } = await import("@/app/api/auth/[...all]/route");
    const signIn = async () => {
      const res = await POST(
        new Request("http://localhost:3000/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify(DEMO_LOGIN),
        }),
      );
      return ((await res.json()) as { user: { id: string } }).user.id;
    };

    // The first visitor leaves a dosa in the cart...
    const userId = await signIn();
    const ctx = { db, catalog: await loadCatalog(db), userId, profile: await requireProfile(db, userId), now: NOON_IST, simSpeed: 1 };
    await ops.add_to_cart.run(ctx, { dish_id: "D0001", quantity: 1, replace_cart: false });
    expect((await ops.view_cart.run(ctx)).lines).toHaveLength(1);

    // ...moves Asha to Mumbai, drops her peanut allergy and leaves a note...
    await saveProfile(db, userId, { displayName: "Someone", city: "Mumbai", diet: "nonveg", allergens: [], budget: 5000 });
    await ops.remember_preference.run(ctx, { note: "likes it extra spicy" });

    // ...and the next sign-in starts clean: Asha as the README describes her, no notes, an empty cart.
    await signIn();
    expect((await ops.view_cart.run(ctx)).lines).toEqual([]);
    expect(await requireProfile(db, userId)).toMatchObject({
      displayName: "Asha",
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget: 600,
    });
    expect(await listPreferences(db, userId)).toEqual([]);

    // Nobody else's cart is touched.
    const other = await newUser({ diet: "veg", city: "Bengaluru" });
    await ops.add_to_cart.run(other, { dish_id: "D0001", quantity: 1, replace_cart: false });
    expect(await resetDemoOnSignIn(other.db, other.userId)).toBe(false);
    expect((await ops.view_cart.run(other)).lines).toHaveLength(1);
  });
});
