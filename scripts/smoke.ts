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

function check(step: string, ok: boolean, detail: string) {
  results.push({ step, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${step}  (${detail})`);
}

async function main() {
  const health = await call("GET", "/api/health");
  check("health + database", health.status === 200 && health.json.restaurants === 120 && health.json.dishes === 3000,
    `${health.status}, ${health.json.restaurants} restaurants, ${health.json.dishes} dishes, commit ${health.json.commit}, ${health.ms} ms`);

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

  const cancel = await call("POST", `/api/orders/${placed.json.order_id}/cancel`, {}, token);
  check("cancel before cooking (or refuse once cooking)", cancel.json.status === "CANCELLED" || cancel.json.error?.code === "CANCEL_NOT_ALLOWED",
    `${cancel.json.status ?? cancel.json.error?.code}`);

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
