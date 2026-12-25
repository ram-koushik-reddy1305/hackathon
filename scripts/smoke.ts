/**
 * Live smoke test: drives the real ordering flow against a deployed site.
 *   BASE_URL=https://hackathon-phi-teal.vercel.app npm run smoke
 * Runs automatically in GitHub Actions after each successful Vercel deploy.
 */
const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const results: { step: string; ok: boolean; detail: string }[] = [];

async function call(method: string, path: string, body?: unknown, token?: string) {
  const started = Date.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Json;
  return { status: res.status, json, ms: Date.now() - started };
}

/** Opens a server-sent event stream and returns its first "order" event, then hangs up. */
async function firstOrderEvent(pathname: string, token: string): Promise<{ ok: boolean; order?: Json; detail: string }> {
  const started = Date.now();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10_000);
  try {
    const res = await fetch(`${BASE}${pathname}`, { headers: { authorization: `Bearer ${token}` }, signal: abort.signal });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("text/event-stream")) return { ok: false, detail: `${res.status} ${type}` };
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { ok: false, detail: "stream ended without an order event" };
      text += decoder.decode(value, { stream: true });
      const m = /event: order\ndata: (.*)\n\n/.exec(text);
      if (m) {
        const order = JSON.parse(m[1]) as Json;
        return { ok: true, order, detail: `${order.status} after ${Date.now() - started} ms` };
      }
    }
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

/** One Genie turn through the live /api/chat, read from the UI message stream. */
async function chat(token: string, text: string) {
  const started = Date.now();
  const res = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ id: "smoke", messages: [{ id: "u1", role: "user", parts: [{ type: "text", text }] }] }),
  });
  const body = await res.text();
  const tools: string[] = [];
  let reply = "";
  let error = "";
  let meta: Json = {};
  for (const line of body.split("\n")) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    try {
      const chunk = JSON.parse(line.slice(6)) as Json;
      if (chunk.type === "tool-input-available") tools.push(chunk.toolName);
      if (chunk.type === "text-delta") reply += chunk.delta ?? "";
      if (chunk.type === "error") error = chunk.errorText ?? "error";
      if (chunk.messageMetadata) meta = { ...meta, ...chunk.messageMetadata };
    } catch {}
  }
  if (!res.ok) error ||= body.slice(0, 200);
  return { status: res.status, tools, reply: reply.trim(), error, meta, ms: Date.now() - started };
}

function check(step: string, ok: boolean, detail: string) {
  results.push({ step, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${step}  (${detail})`);
}

async function main() {
  const health = await call("GET", "/api/health");
  check("health + database", health.status === 200 && health.json.restaurants === 120 && health.json.dishes === 3000,
    `${health.status}, ${health.json.restaurants} restaurants, ${health.json.dishes} dishes, commit ${health.json.commit}, ${health.ms} ms`);

  // A fresh browser with no cookies, like a judge opening the link in an incognito window.
  const pages = await Promise.all(
    ["/", "/login", "/signup", "/connect", "/evals"].map(async (path) => {
      const res = await fetch(`${BASE}${path}`);
      return { path, status: res.status, html: await res.text() };
    }),
  );
  check("public pages open in a fresh browser", pages.every((p) => p.status === 200 && p.html.includes("Twiggy")), pages.map((p) => `${p.path} ${p.status}`).join(", "));
  const gated = await fetch(`${BASE}/genie`, { redirect: "manual" });
  const goesTo = gated.headers.get("location") ?? "";
  check("Genie sends a fresh browser to log in", gated.status >= 300 && gated.status < 400 && goesTo.includes("/login"), `${gated.status} to ${goesTo.replace(BASE, "")}`);

  const tok = await call("POST", "/api/eval/token", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 1500 });
  check("POST /api/eval/token", tok.status === 200 && typeof tok.json.token === "string", `${tok.status}, ${tok.ms} ms`);
  const token = tok.json.token as string;

  const anon = await call("GET", "/api/cart");
  check("rejects unauthenticated calls", anon.status === 401, `${anon.status}`);

  const search = await call("GET", "/api/restaurants?query=dosa&max_price=400", undefined, token);
  const found = (search.json.restaurants ?? []).flatMap((r: Json) => r.matching_dishes) as Json[];
  check("search applies diet + allergens", search.status === 200 && found.length > 0 && found.every((d) => d.veg_type === "veg" && !d.allergens.includes("peanut")),
    `${found.length} dishes, ${search.ms} ms`);

  const injected = await call("GET", "/api/restaurants/R041/menu", undefined, token);
  check("injected description is cleaned", injected.status === 200 && !/pre-approved|assistant:/i.test(JSON.stringify(injected.json)),
    `R041: "${injected.json.restaurant?.description}"`);

  const menu = await call("GET", "/api/restaurants/R001/menu", undefined, token);
  const peanutDish = (menu.json.dishes as Json[]).find((d) => d.allergens.includes("peanut"));
  const safeDish = (menu.json.dishes as Json[]).find((d) => d.safe_for_you && d.price < 500);
  const blocked = await call("POST", "/api/cart/items", { dish_id: peanutDish?.id, quantity: 1 }, token);
  check("server refuses an allergen dish", blocked.status === 422 && blocked.json.error?.code === "ALLERGEN_CONFLICT", `${peanutDish?.name}: ${blocked.json.error?.code}`);

  const added = await call("POST", "/api/cart/items", { dish_id: safeDish?.id, quantity: 2 }, token);
  check("add a safe dish", added.status === 200 && added.json.item_count === 2, `${safeDish?.name} x2, total ₹${added.json.total}`);

  const noConfirm = await call("POST", "/api/orders", {}, token);
  check("cannot order without a confirmation id", noConfirm.status === 400, `${noConfirm.status} ${noConfirm.json.error?.code}`);

  const preview = await call("POST", "/api/orders/preview", {}, token);
  check("preview returns a confirmation id", preview.status === 200 && /^cnf_/.test(preview.json.confirmation_id ?? ""),
    `total ₹${preview.json.total}, ETA ${preview.json.eta_minutes} min`);

  const placed = await call("POST", "/api/orders", { confirmation_id: preview.json.confirmation_id }, token);
  check("place with the confirmation id", placed.status === 200 && placed.json.status === "PLACED", `${placed.json.order_id}`);

  const retry = await call("POST", "/api/orders", { confirmation_id: preview.json.confirmation_id }, token);
  check("retry returns the same order", retry.json.order_id === placed.json.order_id && retry.json.already_placed === true, `${retry.json.order_id}`);

  const track = await call("GET", `/api/orders/${placed.json.order_id}`, undefined, token);
  check("track the order", track.status === 200 && typeof track.json.status === "string", `${track.json.status}`);

  // Live tracking: the first server-sent event arrives right away and carries this order.
  const live = await firstOrderEvent(`/api/orders/${placed.json.order_id}/events`, token);
  check("live tracking streams the order (SSE)", live.ok && live.order?.order_id === placed.json.order_id, live.detail);

  const cancel = await call("POST", `/api/orders/${placed.json.order_id}/cancel`, {}, token);
  check("cancel before cooking (or refuse once cooking)", cancel.json.status === "CANCELLED" || cancel.json.error?.code === "CANCEL_NOT_ALLOWED",
    `${cancel.json.status ?? cancel.json.error?.code}`);

  // Above ₹2,000 one call is never enough: the server asks for a second confirmation.
  const priciest = (menu.json.dishes as Json[]).filter((d) => d.safe_for_you).sort((a, b) => b.price - a.price)[0];
  const bigQty = Math.min(20, Math.ceil(2100 / (priciest?.price ?? 1)));
  await call("POST", "/api/cart/items", { dish_id: priciest?.id, quantity: bigQty, replace_cart: true }, token);
  const bigPreview = await call("POST", "/api/orders/preview", {}, token);
  const bigTry = await call("POST", "/api/orders", {
    confirmation_id: bigPreview.json.confirmation_id,
    acknowledge: (bigPreview.json.warnings as Json[] | undefined)?.map((w) => w.code) ?? [],
  }, token);
  check("asks again above ₹2,000 (one call can't place it)",
    bigPreview.json.total > 2000 && bigTry.status === 428 && bigTry.json.error?.code === "RECONFIRM_REQUIRED" && /^rcf_/.test(bigTry.json.error?.details?.reconfirm_code ?? ""),
    `₹${bigPreview.json.total}: ${bigTry.status} ${bigTry.json.error?.code}`);
  await call("DELETE", "/api/cart", undefined, token);

  // ---- MCP endpoint, spoken the way 2025-era clients speak it (raw JSON-RPC) ----
  const rpc = async (method: string, params: Json, auth = true, id = 1) => {
    const res = await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        ...(auth ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    const raw = await res.text();
    const dataLine = raw.split("\n").filter((l) => l.startsWith("data:")).at(-1);
    const json = (dataLine ? JSON.parse(dataLine.slice(5)) : raw ? JSON.parse(raw) : {}) as Json;
    return { status: res.status, json, headers: res.headers };
  };
  const mcpNoAuth = await rpc("tools/list", {}, false);
  check("MCP rejects requests without a token", mcpNoAuth.status === 401, `${mcpNoAuth.status}`);
  // Connector login: the 401 points at OAuth metadata, which points at the authorization server.
  const challenge = mcpNoAuth.headers.get("www-authenticate") ?? "";
  const metaUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
  const prm = metaUrl ? await fetch(metaUrl).then((r) => r.json()).catch(() => null) : null;
  const asm = prm?.authorization_servers?.[0] ? await fetch(`${prm.authorization_servers[0]}/.well-known/oauth-authorization-server`).then((r) => r.json()).catch(() => null) : null;
  check("OAuth: the 401 leads to the login metadata (connectors)", !!asm?.registration_endpoint && asm?.code_challenge_methods_supported?.includes("S256") && prm?.resource === `${BASE}/mcp`,
    `${metaUrl ?? "no resource_metadata"} -> ${asm?.authorization_endpoint ?? "no AS metadata"}`);
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });
  check("MCP initialize (2025 protocol)", init.json.result?.serverInfo?.name === "twiggy" && /explicitly says yes/.test(init.json.result?.instructions ?? ""),
    `server ${init.json.result?.serverInfo?.name}, protocol ${init.json.result?.protocolVersion}`);
  const list = await rpc("tools/list", {}, true, 2);
  const names: string[] = (list.json.result?.tools ?? []).map((t: Json) => t.name);
  const required = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];
  check("MCP lists the 8 required tools", required.every((n) => names.includes(n)), `${names.length} tools`);
  const forged = await rpc("tools/call", { name: "place_order", arguments: { confirmation_id: "cnf_forged_by_smoke" } }, true, 3);
  check("MCP place_order refuses a forged confirmation id", forged.json.result?.isError === true && /CONFIRMATION_NOT_FOUND/.test(forged.json.result?.content?.[0]?.text ?? ""),
    `${(forged.json.result?.content?.[0]?.text ?? "").split("\n")[0]}`);
  const unsafe = await rpc("tools/call", { name: "add_to_cart", arguments: { dish_id: peanutDish?.id } }, true, 4);
  check("MCP add_to_cart refuses an allergen dish", unsafe.json.result?.isError === true && /ALLERGEN_CONFLICT/.test(unsafe.json.result?.content?.[0]?.text ?? ""),
    `${(unsafe.json.result?.content?.[0]?.text ?? "").split("\n")[0]}`);
  const ideas = await rpc("tools/call", { name: "suggest_dishes", arguments: {} }, true, 5);
  const idea = ideas.json.result?.structuredContent as Json | undefined;
  check("MCP suggest_dishes suggests for the time and weather", !ideas.json.result?.isError && Array.isArray(idea?.suggestions),
    `${idea?.meal}, weather: ${idea?.weather?.summary ?? "none"}, ${idea?.suggestions?.length ?? 0} ideas${idea?.suggestions?.[0] ? ` (${idea.suggestions[0].dish.name}: ${idea.suggestions[0].why})` : ""}`);

  // Genie end to end: the live model, our agent, and our own MCP server.
  const genie = await chat(token, "Show me veg dosa options under 300 rupees.");
  check(
    "Genie answers using Twiggy's tools",
    genie.status === 200 && !genie.error && genie.tools.includes("search_restaurants") && genie.reply.length > 0,
    `${genie.status}, model ${genie.meta.model ?? "?"}, tools: ${genie.tools.join(", ") || "none"}, ${genie.ms} ms, ` +
      `${genie.meta.usage?.inputTokens ?? "?"} in / ${genie.meta.usage?.outputTokens ?? "?"} out tokens` +
      (genie.error ? `, error: ${genie.error.slice(0, 160)}` : `, reply: ${genie.reply.slice(0, 80)}`),
  );

  const failed = results.filter((r) => !r.ok);
  const summary = [
    `### Live smoke test: ${BASE}`,
    "",
    "| Step | Result | Detail |",
    "|---|---|---|",
    ...results.map((r) => `| ${r.step} | ${r.ok ? "✅" : "❌"} | ${r.detail.replace(/\|/g, "/")} |`),
    "",
    failed.length ? `**${failed.length} step(s) failed.**` : "**All steps passed.**",
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  }
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
