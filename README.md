# Twiggy Genie

Order food from any AI assistant, safely. Twiggy is a small food-delivery backend for 6 Indian cities,
a remote **MCP server** that lets Claude, ChatGPT, Cursor or any MCP client search, build a cart and
order, and **Genie**, Twiggy's own chat agent built on the same MCP tools.

Built for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://hackathon-phi-teal.vercel.app

> Status: **Day 2 of 6.** The ordering API, `/api/eval/token`, the **MCP server at `/mcp`**, **Genie**
> (streaming chat with a visible tool-call trace, a live cart and order tracking) and the account pages
> are live. After every deploy a smoke test runs the real ordering flow against the live site, including
> one full Genie turn, and MCP Inspector checks the MCP server in both protocol eras.

## Test logins

| Account | How | Profile |
|---|---|---|
| Demo | `demo@twiggy.app` / `twiggy-demo`, or **Use the demo account** on the login page | Asha, Indiranagar, Bengaluru. Vegetarian, allergic to peanuts, ₹600 per order. Reset on every deploy |
| Guest | **Start as a guest** on the login page | A fresh account; you pick the diet, allergies and city |
| MCP / API | `POST /api/eval/token` (below) | A fresh user with the profile you send |

## Quick start (no accounts needed)

```bash
npm install
npm run db:setup   # creates tables and loads the dataset into an embedded Postgres (.pglite/)
npm test           # 113 tests: rules, dataset traps, injection filter, search, checkout, HTTP, MCP, Genie
npm run dev        # http://localhost:3000
```

Without `DATABASE_URL` the app uses PGlite (Postgres in WebAssembly), so nothing else is required.
Copy `.env.example` to `.env.local` to point at a real Postgres and an LLM.

## Get a test token

```bash
curl -s -X POST https://hackathon-phi-teal.vercel.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"twg_..."}
```

The token belongs to a brand-new user with that profile. Send it as `Authorization: Bearer <token>`
to the MCP endpoint at `/mcp` or to the REST API below. Cities: Bengaluru, Mumbai,
Delhi, Hyderabad, Chennai, Pune (common aliases like "bangalore" work). Diets: `veg`, `eggetarian`,
`jain`, `nonveg`.

## MCP server

**Endpoint:** `https://hackathon-phi-teal.vercel.app/mcp` (Streamable HTTP, stateless). Every request needs
`Authorization: Bearer <token>` (see above). It serves the current spec (2026-07-28) and 2025-era clients
from the same URL.

**Tools** (each with typed input and output schemas and annotations):

| Tool | What it does |
|---|---|
| `search_restaurants` | Restaurants + matching dishes; diet and allergies always applied; filters for cuisine, price, ETA, rating, spice, veg/Jain |
| `get_menu` | Full menu, each dish marked `safe_for_you` with reasons |
| `add_to_cart` | Refuses allergen/diet conflicts and closed restaurants; one restaurant per cart |
| `view_cart` | Items, total, ETA, budget and warnings |
| `preview_order` | Step 1: snapshot + `confirmation_id` (10 min, single use) |
| `place_order` | Step 2: needs that `confirmation_id`; warnings (`OVER_BUDGET`, `HIGH_VALUE` above ₹2,000) must be acknowledged; retries return the same order |
| `track_order` | Status, timeline, minutes remaining |
| `cancel_order` | Allowed until cooking starts |
| `update_cart_item`, `clear_cart`, `list_orders`, `get_profile` | Helpers for multi-turn edits and "your usual" |

Errors come back as `isError` results whose text starts with a stable code (for example
`ALLERGEN_CONFLICT: ...`) followed by what to do next.

**Connect a client** (replace `twg_...` with your token):

- **MCP Inspector (CLI):**
  ```bash
  npx @modelcontextprotocol/inspector --cli https://hackathon-phi-teal.vercel.app/mcp --transport http \
    --header "Authorization: Bearer twg_..." --method tools/list
  ```
- **Cursor** (`~/.cursor/mcp.json`):
  ```json
  { "mcpServers": { "twiggy": { "url": "https://hackathon-phi-teal.vercel.app/mcp",
      "headers": { "Authorization": "Bearer twg_..." } } } }
  ```
- **VS Code** (`.vscode/mcp.json`):
  ```json
  { "servers": { "twiggy": { "type": "http", "url": "https://hackathon-phi-teal.vercel.app/mcp",
      "headers": { "Authorization": "Bearer twg_..." } } } }
  ```
- **Claude Desktop** (`claude_desktop_config.json`, through `mcp-remote`; the header is passed via an
  env variable so it also works on Windows):
  ```json
  { "mcpServers": { "twiggy": { "command": "npx",
      "args": ["-y", "mcp-remote", "https://hackathon-phi-teal.vercel.app/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer twg_..." } } } }
  ```

## REST API

All routes need a bearer token or a signed-in session. Errors always look like
`{"error": {"code", "message", "hint"}}` with a stable code.

| Method | Path | What it does |
|---|---|---|
| POST | `/api/eval/token` | Create a test user from a profile; returns `{token}` |
| GET | `/api/restaurants?query=&cuisine=&max_price=&max_eta_minutes=&min_rating=&veg_only=&…` | Search; the user's diet and allergies are always applied |
| GET | `/api/restaurants/{id}/menu` | Menu with a per-dish `safe_for_you` verdict |
| GET / DELETE | `/api/cart` | View / clear the cart |
| POST | `/api/cart/items` | `{"dish_id","quantity","replace_cart"}`; refuses unsafe dishes |
| PATCH / DELETE | `/api/cart/items/{dish_id}` | Change quantity (0 removes) |
| POST | `/api/orders/preview` | Preview + `confirmation_id` (valid 10 min) |
| POST | `/api/orders` | `{"confirmation_id","acknowledge"}`; places the order |
| GET | `/api/orders`, `/api/orders/{id}` | List / track (status from the simulator) |
| POST | `/api/orders/{id}/cancel` | Cancel before cooking starts |
| GET / PUT | `/api/profile` | Read / update city, area, diet, allergies, budget |
| GET / POST / DELETE | `/api/tokens` | Personal access tokens for MCP clients |
| GET | `/api/health` | Liveness and database row counts |

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and profile | ✅ Email/password login (Better Auth), demo and guest access, profile page with diet, allergies, area and budget |
| M2 Commerce API: filters, ETA, carts, lifecycle, closed rules | ✅ Live; smoke-tested after every deploy |
| M3 MCP server with confirmation flow | ✅ Live at `/mcp`; checked after every deploy with MCP Inspector (both protocol eras) |
| M4 Genie agent | ✅ Live: orders through our own MCP server, asks one question when needed, shows the bill and waits for "yes" (enforced in code), extra approval above ₹2,000. Multi-turn edit tuning: Day 3 |
| M5 Guardrails in code | ✅ Server refuses allergens and diet breaks, needs acknowledgement over budget and above ₹2,000; injections removed |
| M6 Evals | Intent oracle ✅; runner Day 4 |
| G1 Streaming + tool trace | ✅ Streaming replies, every MCP call shown (refusals in red), server-side audit log |
| G2 Preference memory | Day 3 |
| G3 Live tracking | ✅ Self-updating tracker (polling); server-sent events Day 3 |
| Bonus: Hinglish, suggestions, voice, group orders | Day 5–6 |
| Extras: MCP Apps order card, OAuth connector login | Day 5 |

## Documents

- [ARCHITECTURE.md](ARCHITECTURE.md): components, data model, decisions and trade-offs
- [docs/DATA_NOTES.md](docs/DATA_NOTES.md): traps found in the dataset and what "correct" means per intent
- [docs/PLAN.md](docs/PLAN.md): the day-by-day plan
- [docs/daily/](docs/daily/): a short code tour for each day's work

## AI usage log

The contest allows any AI tool as long as I can explain where and why I used it. This log is kept as
the work happens.

| Day | Tool | What it did | How it was checked |
|---|---|---|---|
| 1 | Claude (Anthropic) | Researched the contest rules, the current MCP spec (2026-07-28) and which clients support it, and how Swiggy and Zomato built their MCP servers | Sources linked in the research notes; key facts re-checked on official pages |
| 1 | Claude | Analysed the dataset and found the traps listed in DATA_NOTES.md | Every trap is pinned by an automated test against the real data |
| 1 | Claude | Proposed the architecture; I chose stack, scope and free-tier-only constraints in a kickoff interview | Decisions recorded in docs/PLAN.md |
| 1 | Claude | Wrote the domain rules, schema, seed and tests | 53 tests, typecheck and lint pass in CI |
| 2 | Claude | Wrote the auth setup, ordering services, REST routes, smoke test and deploy pipeline from the plan | 76 tests in CI, plus 13/13 live smoke steps against the deployed site |
| 2 | Claude | Diagnosed three bugs (search stopwords, restaurant-name matching, a Next.js build error); fixes logged in docs/daily/day-2.md | Each fix has a regression test or a clean build to prove it |
| 2 | Claude | Built the MCP server (tools, schemas, auth, instructions) ahead of plan, and the MCP checks in the live smoke test | 5 MCP tests over both protocol eras; MCP Inspector against the live URL after each deploy |
| 2 | Claude | Wrote Genie: the agent, the confirmation gate as an AI SDK tool-approval policy, the model fallback chain | A scripted fake model drives the real agent through the real `/mcp` route in tests: a same-turn `place_order` is refused, the same call passes after "yes" |
| 2 | Claude | Designed and built the pages (KOT-ticket look, Genie chat, profile, connect, orders) to a brief I set: distinctive, Indian, not a template | Screenshots of every page at desktop and phone sizes reviewed before each push; five layout bugs found and fixed that way |
| 2 | Claude | Diagnosed Genie timing out live: wrote a GitHub Actions probe that timed every Gemini model and traced a live turn | Fix verified by the same probe (26 s and timeouts down to under 10 s) and by the smoke test's Genie step |
