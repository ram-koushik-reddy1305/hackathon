/**
 * The Twiggy order card, as an MCP Apps view (the io.modelcontextprotocol/ui
 * extension). Hosts that support MCP Apps (Claude, ChatGPT and others) show it
 * in a sandboxed iframe under preview_order, place_order, track_order and
 * view_cart, and pass it the tool's result over postMessage. Hosts that don't
 * ignore it and show the text result as before.
 *
 * One self-contained HTML document: no scripts, fonts or images from anywhere
 * else, so it needs no content-security exceptions. Everything from the tool
 * result is written with textContent, never as HTML: restaurant names come
 * from restaurants.
 */
export const ORDER_CARD_URI = "ui://twiggy/order-card.html";
export const MCP_APP_MIME = "text/html;profile=mcp-app";
/** The MCP Apps protocol version this view speaks. */
export const MCP_APPS_PROTOCOL = "2026-01-26";

export const ORDER_CARD_HTML = /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Twiggy order</title>
<style>
  :root {
    --paper: #ffffff; --ink: #1c2420; --muted: #5d6b63; --rule: #c9d2cc;
    --brand: #b4440c; --chili: #c81d3e; --chili-tint: #fde8ec; --turmeric: #b7791f; --stamp: #c2185b;
    --mono: "Courier Prime", "Courier New", ui-monospace, monospace;
    --sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  [data-theme="dark"] {
    --paper: #f4f1e8; --ink: #1c2420; --muted: #55605a; --rule: #c4c9c2;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: transparent; color: var(--ink); font-family: var(--sans); }
  body { padding: 4px 2px 10px; }
  .ticket {
    position: relative; max-width: 380px; margin: 0 auto; background: var(--paper);
    padding: 16px 18px 22px; font-family: var(--mono); font-size: 14px; line-height: 1.45;
    box-shadow: 0 1px 2px rgba(28,36,32,.08), 0 8px 24px -12px rgba(28,36,32,.25);
    -webkit-mask: radial-gradient(6px at 50% 100%, transparent 98%, #000) 50% 100% / 12px 100% repeat-x;
            mask: radial-gradient(6px at 50% 100%, transparent 98%, #000) 50% 100% / 12px 100% repeat-x;
  }
  .head { display: flex; justify-content: space-between; align-items: baseline; font-weight: 700; letter-spacing: .04em; }
  .kind { font-weight: 400; color: var(--muted); }
  .rule { border: 0; border-top: 1px dashed var(--rule); margin: 10px 0; }
  .who { margin: 0; font-weight: 700; }
  .meta { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
  .line { display: flex; gap: 8px; margin: 4px 0; }
  .line .name { flex: 1; min-width: 0; }
  .line .amt { white-space: nowrap; }
  .total { display: flex; justify-content: space-between; font-weight: 700; font-size: 16px; margin-top: 4px; }
  .small { display: flex; justify-content: space-between; color: var(--muted); font-size: 13px; }
  .warn { margin: 10px 0 0; padding: 6px 8px; border-left: 3px solid var(--chili); background: var(--chili-tint); color: var(--chili); font-family: var(--sans); font-size: 13px; }
  .foot { margin: 12px 0 0; font-family: var(--sans); font-size: 13px; color: var(--muted); }
  .foot strong { color: var(--ink); }
  .stamp {
    position: absolute; right: 12px; top: 12px; transform: rotate(-10deg);
    border: 2.5px solid currentColor; border-radius: 6px; padding: 2px 8px;
    font-family: var(--sans); font-weight: 800; font-size: 15px; letter-spacing: .12em; opacity: .85;
    color: var(--stamp);
  }
  .stamp.done { color: var(--brand); }
  .stamp.off { color: var(--muted); }
  .steps { list-style: none; display: flex; gap: 4px; padding: 0; margin: 12px 0 0; font-family: var(--sans); font-size: 11px; color: var(--muted); }
  .steps li { flex: 1; text-align: center; }
  .steps li::before { content: ""; display: block; height: 4px; border-radius: 2px; background: var(--rule); margin-bottom: 4px; }
  .steps li.on { color: var(--ink); }
  .steps li.on::before { background: var(--brand); }
  .steps li.now { font-weight: 700; }
  .empty { color: var(--muted); font-family: var(--sans); }
  @media (prefers-reduced-motion: no-preference) { .stamp { animation: thud .25s ease-out both; } }
  @keyframes thud { from { transform: rotate(-10deg) scale(1.4); opacity: 0; } to { transform: rotate(-10deg) scale(1); opacity: .85; } }
</style>
</head>
<body>
<div id="card" class="ticket" aria-live="polite"><p class="empty">Waiting for Twiggy&hellip;</p></div>
<script>
(function () {
  "use strict";
  var card = document.getElementById("card");
  var STEPS = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Cooking"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"]];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function rupees(n) { return "\\u20b9" + Number(n || 0).toLocaleString("en-IN"); }
  function head(kind) {
    var h = el("div", "head");
    h.appendChild(el("span", "", "TWIGGY"));
    h.appendChild(el("span", "kind", kind));
    return h;
  }
  function lines(list) {
    var frag = document.createDocumentFragment();
    (list || []).forEach(function (l) {
      var row = el("div", "line");
      row.appendChild(el("span", "", l.quantity + "\\u00d7"));
      row.appendChild(el("span", "name", l.name));
      row.appendChild(el("span", "amt", rupees(l.line_total != null ? l.line_total : l.price * l.quantity)));
      frag.appendChild(row);
    });
    return frag;
  }
  function money(label, value, cls) {
    var r = el("div", cls || "small");
    r.appendChild(el("span", "", label));
    r.appendChild(el("span", "", rupees(value)));
    return r;
  }
  function show(nodes) {
    card.textContent = "";
    nodes.forEach(function (n) { if (n) card.appendChild(n); });
    resized();
  }

  function bill(d) {
    var warn = (d.warnings || []).map(function (w) { return el("p", "warn", w.message); });
    show([head("BILL"), el("p", "who", d.restaurant && d.restaurant.name),
      el("p", "meta", "To " + (d.deliver_to ? d.deliver_to.area : "") + " \\u00b7 about " + d.eta_minutes + " min"),
      el("hr", "rule"), lines(d.lines), el("hr", "rule"),
      money("Items", d.subtotal), money("Delivery", d.delivery_fee), money("Total", d.total, "total")]
      .concat(warn)
      .concat([el("p", "foot", "Not placed yet. Reply yes to place this exact bill.")]));
  }

  function order(d) {
    var cancelled = d.status === "CANCELLED";
    var delivered = d.status === "DELIVERED";
    var stamp = el("div", "stamp" + (delivered ? " done" : cancelled ? " off" : ""), cancelled ? "CANCELLED" : delivered ? "DELIVERED" : "CONFIRMED");
    var at = STEPS.map(function (s) { return s[0]; }).indexOf(d.status);
    var steps = el("ol", "steps");
    if (!cancelled) STEPS.forEach(function (s, i) {
      var li = el("li", (i <= at ? "on" : "") + (i === at ? " now" : ""), s[1]);
      if (i === at) li.setAttribute("aria-current", "step");
      steps.appendChild(li);
    });
    var when = cancelled ? "Cancelled" + (d.cancel_reason ? ": " + d.cancel_reason : "")
      : delivered ? "Delivered" : d.arrives_at_ist ? "Arrives around " + d.arrives_at_ist + (d.minutes_remaining != null ? " (" + d.minutes_remaining + " min)" : "") : "About " + d.eta_minutes + " min";
    show([head(""), stamp, el("p", "who", d.restaurant && d.restaurant.name),
      el("p", "meta", d.order_id + " \\u00b7 to " + (d.deliver_to ? d.deliver_to.area : "")),
      el("hr", "rule"), lines(d.lines), el("hr", "rule"), money("Total", d.total, "total"),
      cancelled ? null : steps, el("p", "foot", when)]);
  }

  function cart(d) {
    if (!d.lines || !d.lines.length) return show([head("CART"), el("p", "empty", "The cart is empty.")]);
    show([head("CART"), el("p", "who", d.restaurant && d.restaurant.name), el("hr", "rule"), lines(d.lines), el("hr", "rule"),
      money("Total", d.total, "total"), el("p", "foot", d.item_count + (d.item_count === 1 ? " item" : " items") + ". Ask for the bill when it's ready.")]);
  }

  var TITLES = {
    RECONFIRM_REQUIRED: "One more yes needed",
    ACKNOWLEDGEMENT_REQUIRED: "Needs your OK first",
    ALLERGEN_CONFLICT: "Not safe for you",
    DIET_VIOLATION: "Not in your diet",
    CART_CHANGED_SINCE_PREVIEW: "The cart changed",
    CONFIRMATION_EXPIRED: "That bill expired",
    CONFIRMATION_NOT_FOUND: "No such bill",
    RESTAURANT_CLOSED: "Restaurant closed",
    ADDRESS_CHANGED_SINCE_PREVIEW: "Your address changed",
    ALREADY_ON_BILL: "Already on your bill"
  };
  function refusal(result) {
    var text = (result.content && result.content[0] && result.content[0].text) || "";
    var err = null;
    var i = text.indexOf("{\\"error\\"");
    if (i >= 0) { try { err = JSON.parse(text.slice(i)).error; } catch (e) { err = null; } }
    var code = err ? err.code : "";
    var msg = code === "RECONFIRM_REQUIRED" && err.details
      ? "This order is " + rupees(err.details.total) + ", above \\u20b92,000. Twiggy places it only after you confirm once more."
      : (err ? err.message : text.split("\\n")[0]);
    show([head("NOTE"), el("p", "who", TITLES[code] || "Twiggy said no"), el("p", "warn", msg)]);
  }

  function render(result) {
    if (!result) return;
    if (result.isError) return refusal(result);
    var d = result.structuredContent;
    if (!d && result.content && result.content[0] && result.content[0].text) { try { d = JSON.parse(result.content[0].text); } catch (e) { d = null; } }
    if (!d) return;
    if (d.order_id) return order(d);
    if (d.orders && d.orders[0]) return order(d.orders[0]);
    if (d.confirmation_id) return bill(d);
    if (Array.isArray(d.lines)) return cart(d);
  }

  /* ---- MCP Apps: JSON-RPC over postMessage with the host ---- */
  var nextId = 1, waiting = {};
  function post(msg) { window.parent.postMessage(msg, "*"); }
  function notify(method, params) { post({ jsonrpc: "2.0", method: method, params: params || {} }); }
  function request(method, params) {
    var id = nextId++;
    post({ jsonrpc: "2.0", id: id, method: method, params: params });
    return new Promise(function (resolve, reject) { waiting[id] = { resolve: resolve, reject: reject }; });
  }
  function theme(ctx) { if (ctx && ctx.theme) document.documentElement.setAttribute("data-theme", ctx.theme); }
  var lastHeight = 0;
  function resized() {
    var h = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (h !== lastHeight) { lastHeight = h; notify("ui/notifications/size-changed", { height: h }); }
  }

  window.addEventListener("message", function (e) {
    var m = e.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id !== undefined && !m.method && waiting[m.id]) {
      var w = waiting[m.id]; delete waiting[m.id];
      return m.error ? w.reject(m.error) : w.resolve(m.result);
    }
    if (m.method === "ui/notifications/tool-result") return render(m.params);
    if (m.method === "ui/notifications/host-context-changed") return theme(m.params);
    if (m.method && m.id !== undefined) post({ jsonrpc: "2.0", id: m.id, result: {} }); // e.g. ui/resource-teardown
  });

  request("ui/initialize", { appInfo: { name: "twiggy-order-card", version: "1.0.0" }, appCapabilities: {}, protocolVersion: "${MCP_APPS_PROTOCOL}" })
    .then(function (r) { theme(r && r.hostContext); }, function () {})
    .then(function () { notify("ui/notifications/initialized"); resized(); });

  // ChatGPT's Apps SDK also exposes the result as window.openai.toolOutput.
  function fromOpenAI() { var o = window.openai && window.openai.toolOutput; if (o) render({ structuredContent: o }); }
  window.addEventListener("openai:set_globals", fromOpenAI);
  fromOpenAI();

  if (window.ResizeObserver) new ResizeObserver(resized).observe(document.body);
})();
</script>
</body>
</html>`;
