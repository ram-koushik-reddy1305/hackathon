/**
 * The HTTP contract, exercised through the real route handlers.
 * POST /api/eval/token is used by the contest's automated tests, so it is pinned here.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { setDbForTests } from "@/db/client";
import { clearCatalogCache } from "@/server/catalog";
import { testDb } from "../helpers";

let evalToken: typeof import("@/app/api/eval/token/route");
let restaurants: typeof import("@/app/api/restaurants/route");
let cartItems: typeof import("@/app/api/cart/items/route");
let preview: typeof import("@/app/api/orders/preview/route");
let ordersRoute: typeof import("@/app/api/orders/route");

beforeAll(async () => {
  setDbForTests(await testDb());
  clearCatalogCache();
  evalToken = await import("@/app/api/eval/token/route");
  restaurants = await import("@/app/api/restaurants/route");
  cartItems = await import("@/app/api/cart/items/route");
  preview = await import("@/app/api/orders/preview/route");
  ordersRoute = await import("@/app/api/orders/route");
});

const post = (url: string, body: unknown, token?: string) =>
  new Request(`http://test${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

async function getToken(profile: Record<string, unknown>) {
  const res = await evalToken.POST(post("/api/eval/token", profile));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { token: string };
  expect(Object.keys(json)).toEqual(["token"]);
  return json.token;
}

describe("POST /api/eval/token (contest contract)", () => {
  it("returns exactly {token} for a valid profile, accepting city aliases and free-form allergens", async () => {
    const token = await getToken({ diet: "veg", allergens: ["Peanuts"], city: "bangalore", budget: 500 });
    expect(token).toMatch(/^twg_/);
  });

  it("rejects bad input with a clear error", async () => {
    const res = await evalToken.POST(post("/api/eval/token", { diet: "carnivore", city: "Bengaluru" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");
    const city = await evalToken.POST(post("/api/eval/token", { diet: "veg", city: "Paris" }));
    expect(city.status).toBe(400);
  });
});

describe("commerce routes with a bearer token", () => {
  it("rejects missing or bad tokens", async () => {
    const res = await restaurants.GET(new Request("http://test/api/restaurants?query=dosa", { headers: { authorization: "Bearer twg_nope" } }));
    expect(res.status).toBe(401);
  });

  it("searches with the token's profile applied, then orders through preview + confirmation", async () => {
    const token = await getToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 1500 });
    const auth = { authorization: `Bearer ${token}` };
    const res = await restaurants.GET(new Request("http://test/api/restaurants?query=dosa&max_price=400", { headers: auth }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { restaurants: { matching_dishes: { id: string; veg_type: string }[] }[] };
    const dish = body.restaurants[0].matching_dishes[0];
    expect(dish.veg_type).toBe("veg");

    expect((await cartItems.POST(post("/api/cart/items", { dish_id: dish.id, quantity: 1 }, token))).status).toBe(200);

    const blocked = await ordersRoute.POST(post("/api/orders", {}, token));
    expect(blocked.status).toBe(400); // confirmation_id is required

    const p = (await (await preview.POST(post("/api/orders/preview", {}, token))).json()) as { confirmation_id: string };
    const placed = await ordersRoute.POST(post("/api/orders", { confirmation_id: p.confirmation_id }, token));
    expect(placed.status).toBe(200);
    expect(((await placed.json()) as { status: string }).status).toBe("PLACED");
  });
});
