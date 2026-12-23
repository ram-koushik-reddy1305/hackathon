import { beforeAll, describe, expect, it } from "vitest";
import { setDbForTests } from "@/db/client";
import { clearCatalogCache } from "@/server/catalog";
import { orderEventStream } from "@/server/order-events";
import { testDb } from "../helpers";

let evalToken: typeof import("@/app/api/eval/token/route");
let restaurants: typeof import("@/app/api/restaurants/route");
let cartItems: typeof import("@/app/api/cart/items/route");
let preview: typeof import("@/app/api/orders/preview/route");
let ordersRoute: typeof import("@/app/api/orders/route");
let cancel: typeof import("@/app/api/orders/[id]/cancel/route");
let events: typeof import("@/app/api/orders/[id]/events/route");

beforeAll(async () => {
  setDbForTests(await testDb());
  clearCatalogCache();
  evalToken = await import("@/app/api/eval/token/route");
  restaurants = await import("@/app/api/restaurants/route");
  cartItems = await import("@/app/api/cart/items/route");
  preview = await import("@/app/api/orders/preview/route");
  ordersRoute = await import("@/app/api/orders/route");
  cancel = await import("@/app/api/orders/[id]/cancel/route");
  events = await import("@/app/api/orders/[id]/events/route");
});

const post = (url: string, body: unknown, token: string) =>
  new Request(`http://test${url}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

async function placeAnOrder(): Promise<{ token: string; orderId: string }> {
  const { token } = (await (await evalToken.POST(post("/api/eval/token", { diet: "veg", allergens: [], city: "Bengaluru", budget: 1500 }, ""))).json()) as { token: string };
  const search = (await (await restaurants.GET(new Request("http://test/api/restaurants?query=dosa", { headers: { authorization: `Bearer ${token}` } }))).json()) as {
    restaurants: { matching_dishes: { id: string }[] }[];
  };
  await cartItems.POST(post("/api/cart/items", { dish_id: search.restaurants[0].matching_dishes[0].id, quantity: 1 }, token));
  const p = (await (await preview.POST(post("/api/orders/preview", {}, token))).json()) as { confirmation_id: string };
  const placed = (await (await ordersRoute.POST(post("/api/orders", { confirmation_id: p.confirmation_id }, token))).json()) as { order_id: string };
  return { token, orderId: placed.order_id };
}

const open = (orderId: string, token?: string) =>
  events.GET(new Request(`http://test/api/orders/${orderId}/events`, { headers: token ? { authorization: `Bearer ${token}` } : {} }), {
    params: Promise.resolve({ id: orderId }),
  });

/** Reads server-sent events until `count` order events arrived or the stream ended. */
async function readEvents(res: Response, count: number): Promise<{ orders: Array<{ order_id: string; status: string }>; ended: boolean }> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const orders: Array<{ order_id: string; status: string }> = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { orders, ended: true };
    text += decoder.decode(value, { stream: true });
    // Every complete event exactly once: consume up to the last blank line.
    const cut = text.lastIndexOf("\n\n");
    if (cut >= 0) {
      for (const m of text.slice(0, cut + 2).matchAll(/event: order\ndata: (.*)\n\n/g)) orders.push(JSON.parse(m[1]));
      text = text.slice(cut + 2);
    }
    if (orders.length >= count) {
      await reader.cancel();
      return { orders, ended: false };
    }
  }
}

describe("GET /api/orders/{id}/events (live tracking)", () => {
  it("streams the order straight away as server-sent events", async () => {
    const { token, orderId } = await placeAnOrder();
    const res = await open(orderId, token);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    const { orders } = await readEvents(res, 1);
    expect(orders[0]).toMatchObject({ order_id: orderId, status: "PLACED" });
  });

  it("answers 401 without a login and 404 for someone else's or a made-up order", async () => {
    const { orderId } = await placeAnOrder();
    expect((await open(orderId)).status).toBe(401);
    const stranger = await placeAnOrder();
    expect((await open(orderId, stranger.token)).status).toBe(404);
    expect((await open("ord_nope", stranger.token)).status).toBe(404);
  });

  it("ends by itself once the order is final", async () => {
    const { token, orderId } = await placeAnOrder();
    await cancel.POST(post(`/api/orders/${orderId}/cancel`, {}, token), { params: Promise.resolve({ id: orderId }) });
    const { orders, ended } = await readEvents(await open(orderId, token), 2);
    expect(ended).toBe(true);
    expect(orders.map((o) => o.status)).toEqual(["CANCELLED"]);
  });
});

describe("orderEventStream", () => {
  it("sends only changes, then stops at a final status", async () => {
    const statuses = ["PLACED", "PLACED", "ACCEPTED", "ACCEPTED", "DELIVERED"];
    let i = 0;
    const view = (status: string) => ({ order_id: "o1", status, can_cancel: false, minutes_remaining: 5 }) as never;
    const stream = orderEventStream(async () => view(statuses[++i]), view(statuses[0]), { tickMs: 1 });
    const { orders, ended } = await readEvents(new Response(stream), 10);
    expect(ended).toBe(true);
    expect(orders.map((o) => o.status)).toEqual(["PLACED", "ACCEPTED", "DELIVERED"]);
  });
});
