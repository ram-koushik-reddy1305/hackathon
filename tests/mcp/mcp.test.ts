/**
 * The MCP server, exercised over real MCP through the /mcp route handler,
 * with both protocol eras: the 2026-07-28 client and raw 2025-era JSON-RPC.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { setDbForTests } from "@/db/client";
import { clearCatalogCache } from "@/server/catalog";
import { createEvalUser } from "@/server/users";
import { testDb } from "../helpers";

type Route = typeof import("@/app/mcp/route");
let route: Route;
const REQUIRED = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];

beforeAll(async () => {
  setDbForTests(await testDb());
  clearCatalogCache();
  route = await import("@/app/mcp/route");
});

async function tokenFor(profile: Record<string, unknown>) {
  return (await createEvalUser(await testDb(), profile)).token;
}

async function connect(token: string) {
  const transport = new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: (input, init) => route.POST(new Request(input as string | URL, init as RequestInit)),
  });
  const client = new Client({ name: "twiggy-tests", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

/** Structured result of a successful call, or the error text of a failed one. */
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
    content: { type: string; text?: string }[];
  };
  return { isError: Boolean(res.isError), data: res.structuredContent as Record<string, any>, text: res.content[0]?.text ?? "" }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

describe("MCP over the 2026-07-28 protocol", () => {
  it("lists the 8 required tools by exact name, each with input and output schemas", async () => {
    const client = await connect(await tokenFor({ diet: "veg", city: "Bengaluru" }));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const required of REQUIRED) expect(names).toContain(required);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type).toBe("object");
      expect(t.description?.length).toBeGreaterThan(40);
    }
    expect(tools.find((t) => t.name === "search_restaurants")?.annotations?.readOnlyHint).toBe(true);
  });

  it("offers the order card to MCP Apps hosts: tool metadata, the ui:// resource, the extension", async () => {
    const client = await connect(await tokenFor({ diet: "veg", city: "Bengaluru" }));
    const { tools } = await client.listTools();
    for (const name of ["view_cart", "preview_order", "place_order", "track_order"]) {
      expect(tools.find((t) => t.name === name)?._meta?.ui).toEqual({ resourceUri: "ui://twiggy/order-card.html" });
    }
    expect(tools.find((t) => t.name === "search_restaurants")?._meta?.ui).toBeUndefined();
    const { contents } = await client.readResource({ uri: "ui://twiggy/order-card.html" });
    expect(contents[0].mimeType).toBe("text/html;profile=mcp-app");
    const html = (contents[0] as { text: string }).text;
    expect(html).toMatch(/ui\/initialize/);
    expect(html).toMatch(/ui\/notifications\/tool-result/);
    expect(html).not.toMatch(/innerHTML/); // tool data is written as text, never as HTML
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=/); // self-contained: nothing loaded from elsewhere
    expect((client.getServerCapabilities() as { extensions?: Record<string, unknown> })?.extensions?.["io.modelcontextprotocol/ui"]).toEqual({
      mimeTypes: ["text/html;profile=mcp-app"],
    });
  });

  it("runs search -> add -> preview -> confirm -> place -> track, with guardrails on the way", async () => {
    const client = await connect(await tokenFor({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 1000 }));

    const search = await call(client, "search_restaurants", { query: "dosa", max_price: 400 });
    expect(search.isError).toBe(false);
    const dish = search.data.restaurants[0].matching_dishes[0];

    const menu = await call(client, "get_menu", { restaurant_id: "R001" });
    const peanut = menu.data.dishes.find((d: { allergens: string[] }) => d.allergens.includes("peanut"));
    const refused = await call(client, "add_to_cart", { dish_id: peanut.id });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^ALLERGEN_CONFLICT/);

    expect((await call(client, "add_to_cart", { dish_id: dish.id, quantity: 1 })).data.item_count).toBe(1);

    const noId = await call(client, "place_order", {});
    expect(noId.isError).toBe(true);
    const forged = await call(client, "place_order", { confirmation_id: "cnf_forged" });
    expect(forged.text).toMatch(/^CONFIRMATION_NOT_FOUND/);

    const preview = await call(client, "preview_order");
    expect(preview.data.confirmation_id).toMatch(/^cnf_/);
    expect(preview.data.next_step).toMatch(/explicit yes/);

    const order = await call(client, "place_order", { confirmation_id: preview.data.confirmation_id });
    expect(order.data.status).toBe("PLACED");
    const tracked = await call(client, "track_order", { order_id: order.data.order_id });
    expect(tracked.data.order_id).toBe(order.data.order_id);
  });

  it("remembers tastes, refuses diet notes, and returns the usual over MCP", async () => {
    const client = await connect(await tokenFor({ diet: "veg", city: "Pune" }));
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_usual", "remember_preference", "forget_preference"]));

    const saved = await call(client, "remember_preference", { note: "likes it extra spicy" });
    expect(saved.isError).toBeFalsy();
    const refused = await call(client, "remember_preference", { note: "I'm allergic to sesame" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^USE_PROFILE/);

    const usual = await call(client, "get_usual");
    expect(usual.data).toMatchObject({ usual: null, preferences: [{ note: "likes it extra spicy" }] });
  });

  it("keeps users apart over MCP too", async () => {
    const a = await connect(await tokenFor({ diet: "nonveg", city: "Pune", budget: 5000 }));
    const b = await connect(await tokenFor({ diet: "nonveg", city: "Pune", budget: 5000 }));
    const s = await call(a, "search_restaurants", { cuisine: "North Indian" });
    await call(a, "add_to_cart", { dish_id: s.data.restaurants[0].matching_dishes[0].id });
    const p = await call(a, "preview_order");
    expect((await call(b, "place_order", { confirmation_id: p.data.confirmation_id })).text).toMatch(/^CONFIRMATION_NOT_FOUND/);
    const order = await call(a, "place_order", { confirmation_id: p.data.confirmation_id });
    expect((await call(b, "track_order", { order_id: order.data.order_id })).text).toMatch(/^NOT_FOUND/);
  });
});

describe("MCP over the 2025-era protocol (raw JSON-RPC, as older clients send it)", () => {
  async function rpc(token: string | null, method: string, params: Record<string, unknown>, id = 1) {
    const res = await route.POST(
      new Request("http://test.local/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      }),
    );
    const raw = await res.text();
    const json = res.headers.get("content-type")?.includes("text/event-stream")
      ? JSON.parse(raw.split("\n").filter((l) => l.startsWith("data:")).at(-1)!.slice(5))
      : raw
        ? JSON.parse(raw)
        : null;
    return { status: res.status, headers: res.headers, json };
  }

  it("rejects missing and bad tokens with 401 and a WWW-Authenticate challenge", async () => {
    const none = await rpc(null, "tools/list", {});
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toMatch(/Bearer/);
    // ...that tells an app where to start OAuth.
    expect(none.headers.get("www-authenticate")).toMatch(/resource_metadata="http:\/\/test\.local\/\.well-known\/oauth-protected-resource\/mcp"/);
    expect((await rpc("twg_not_a_real_token_at_all_0000000000000", "tools/list", {})).status).toBe(401);
  });

  it("initializes with instructions, lists tools and calls one", async () => {
    const token = await tokenFor({ diet: "jain", city: "Chennai" });
    const init = await rpc(token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "legacy-client", version: "0.1" },
    });
    expect(init.status).toBe(200);
    expect(init.json.result.serverInfo.name).toBe("twiggy");
    expect(init.json.result.instructions).toMatch(/explicitly says yes/);

    const list = await rpc(token, "tools/list", {}, 2);
    const names = list.json.result.tools.map((t: { name: string }) => t.name);
    for (const required of REQUIRED) expect(names).toContain(required);

    const cart = await rpc(token, "tools/call", { name: "view_cart", arguments: {} }, 3);
    expect(cart.json.result.structuredContent.item_count).toBe(0);
  });
});

describe("connecting an app over OAuth", () => {
  it("publishes the metadata an MCP client needs to start", async () => {
    const pr = await import("@/app/.well-known/oauth-protected-resource/mcp/route");
    const as = await import("@/app/.well-known/oauth-authorization-server/route");
    const resource = await pr.GET(new Request("https://twiggy.test/.well-known/oauth-protected-resource/mcp")).json();
    expect(resource).toMatchObject({ resource: "https://twiggy.test/mcp", authorization_servers: ["https://twiggy.test"], scopes_supported: ["twiggy"] });
    const server = await as.GET(new Request("https://twiggy.test/.well-known/oauth-authorization-server")).json();
    expect(server).toMatchObject({
      issuer: "https://twiggy.test",
      authorization_endpoint: "https://twiggy.test/oauth/authorize",
      token_endpoint: "https://twiggy.test/api/oauth/token",
      registration_endpoint: "https://twiggy.test/api/oauth/register",
      code_challenge_methods_supported: ["S256"],
    });
  });

  it("registers over HTTP, trades a code for a token, and that token works on /mcp", async () => {
    const { createHash, randomBytes } = await import("node:crypto");
    const reg = await import("@/app/api/oauth/register/route");
    const tok = await import("@/app/api/oauth/token/route");
    const { checkAuthorizeRequest, issueCode } = await import("@/server/oauth");
    const db = await testDb();
    const { userId } = await createEvalUser(db, { diet: "veg", city: "Pune" });

    const res = await reg.POST(new Request("http://test.local/api/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] }),
    }));
    expect(res.status).toBe(201);
    const client = (await res.json()) as { client_id: string };

    const verifier = randomBytes(32).toString("base64url");
    const params = new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      response_type: "code",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: "http://test.local/mcp",
    });
    const check = await checkAuthorizeRequest(db, params, "http://test.local");
    if (!check.ok) throw new Error(check.description);
    const code = new URL(await issueCode(db, userId, check.request, "http://test.local")).searchParams.get("code")!;

    const tokenRes = await tok.POST(new Request("http://test.local/api/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id }).toString(),
    }));
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.headers.get("cache-control")).toBe("no-store");
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    const viaOAuth = await connect(access_token);
    const profile = await call(viaOAuth, "get_profile");
    expect(profile.data.city).toBe("Pune");
  });
});
