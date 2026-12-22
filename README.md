# Twiggy Genie

Order food from any AI assistant, safely. Twiggy is a small food-delivery backend for 6 Indian cities,
a remote **MCP server** that lets Claude, ChatGPT, Cursor or any MCP client search, build a cart and
order, and **Genie**, Twiggy's own chat agent built on the same MCP tools.

Built for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://hackathon-phi-teal.vercel.app

> Status: **Day 2 of 6.** Login, profiles, the ordering API and `/api/eval/token` are live, and a smoke
> test runs the real ordering flow against the live site after every deploy. The MCP server and Genie
> land next. Eval numbers will appear here.

## Quick start (no accounts needed)

```bash
npm install
npm run db:setup   # creates tables and loads the dataset into an embedded Postgres (.pglite/)
npm test           # 76 tests: rules, dataset traps, injection filter, search, checkout, HTTP contract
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
to the REST API below (and, from Day 3, to the MCP endpoint at `/mcp`). Cities: Bengaluru, Mumbai,
Delhi, Hyderabad, Chennai, Pune (common aliases like "bangalore" work). Diets: `veg`, `eggetarian`,
`jain`, `nonveg`.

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
| M1 Auth and profile | ✅ Email/password login (Better Auth), profile API, per-user data everywhere. Pages: Day 3 |
| M2 Commerce API: filters, ETA, carts, lifecycle, closed rules | ✅ Live; smoke-tested after every deploy |
| M3 MCP server with confirmation flow | Confirmation flow ✅ live in the API; MCP endpoint Day 3 |
| M4 Genie agent | Day 3–4 |
| M5 Guardrails in code | ✅ Server refuses allergens and diet breaks, needs acknowledgement over budget and above ₹2,000; injections removed |
| M6 Evals | Intent oracle ✅; runner Day 4 |
| G1 Streaming + tool trace, G2 memory, G3 live tracking | Tool-call audit log ✅; the rest Day 3–4 |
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
