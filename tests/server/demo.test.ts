import { describe, expect, it } from "vitest";
import { setDbForTests } from "@/db/client";
import { preferences } from "@/db/schema";
import { DEMO_LOGIN } from "@/lib/demo";
import { listPreferences } from "@/server/memory";
import { getProfile, saveProfile } from "@/server/profiles";
import { ensureDemoAccount } from "@/server/users";
import { testDb } from "../helpers";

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
});
