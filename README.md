# Twiggy Genie

Order food from any AI assistant, safely. Twiggy is a small food-delivery backend for 6 Indian cities,
a remote **MCP server** that lets Claude, ChatGPT, Cursor or any MCP client search, build a cart and
order, and **Genie**, Twiggy's own chat agent built on the same MCP tools.

Built for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://hackathon-phi-teal.vercel.app

> Status: **Day 5 of 6, feature freeze.** Every mandatory and good-to-have item is live, plus all four
> bonus items (Hinglish, time and weather suggestions, voice, group orders), the MCP Apps order card and
> OAuth connector login. After every deploy a smoke test runs the real ordering flow against the live
> site, including one full Genie turn, the ₹2,000 rule, live tracking and OAuth discovery. Evals:
> [EVALS.md](EVALS.md).

## Test logins

| Account | How | Profile |
|---|---|---|
| Demo | `demo@twiggy.app` / `twiggy-demo`, or **Use the demo account** on the login page | Asha, Indiranagar, Bengaluru. Vegetarian, allergic to peanuts, ₹600 per order. Shared by everyone, so every sign-in starts fresh: this profile, no remembered notes, an empty cart |
| Guest | **Start as a guest** on the login page | A fresh account; you pick the diet, allergies and city |
| MCP / API | `POST /api/eval/token` (below) | A fresh user with the profile you send |

To try a group order, share the cart from Genie as the demo user, then open the link in a private window as a
guest.

## Quick start (no accounts needed)

```bash
npm install
npm run db:setup   # creates tables and loads the dataset into an embedded Postgres (.pglite/)
npm test           # 240 tests: rules, dataset traps, injection filter, search, checkout, HTTP, MCP, Genie, OAuth, evals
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
`Authorization: Bearer <token>`: a personal token (see above), or an OAuth access token when you add Twiggy
as a connector (below). It serves the current spec (2026-07-28) and 2025-era clients from the same URL.

**Tools** (each with typed input and output schemas and annotations):

| Tool | What it does |
|---|---|
| `search_restaurants` | Restaurants + matching dishes; diet and allergies always applied; filters for cuisine, price, ETA, rating, spice, veg/Jain |
| `get_menu` | Full menu, each dish marked `safe_for_you` with reasons |
| `add_to_cart` | Refuses allergen/diet conflicts and closed restaurants; one restaurant per cart |
| `view_cart` | Items, total, ETA, budget and warnings |
| `preview_order` | Step 1: snapshot + `confirmation_id` (10 min, single use) |
| `place_order` | Step 2: needs that `confirmation_id`; warnings (`OVER_BUDGET`, `HIGH_VALUE` above ₹2,000) must be acknowledged; above ₹2,000 the first call returns `RECONFIRM_REQUIRED` and only a second call with its `reconfirm_code` places the order; retries return the same order |
| `track_order` | Status, timeline, minutes remaining |
| `cancel_order` | Allowed until cooking starts |
| `update_cart_item`, `clear_cart`, `list_orders`, `get_profile` | Helpers for multi-turn edits ("make it two") and order history |
| `get_usual`, `remember_preference`, `forget_preference` | Memory: the order placed most often (re-checked against today's profile) and tastes the user asked to keep; diet and allergy notes are refused because the profile enforces those |
| `suggest_dishes` | Ideas for right now: dishes for the meal of the day and the current weather at the user's address (rain, heat, cold), safe for them, within budget, each with a reason |
| `start_group_order` | Shares the cart as a link; friends add their own dishes, each checked against the friend's own profile |

`view_cart`, `preview_order`, `place_order` and `track_order` also render as a **Twiggy ticket** in hosts that
support MCP Apps (`_meta.ui.resourceUri` → `ui://twiggy/order-card.html`, `text/html;profile=mcp-app`).
`search_restaurants` understands Hinglish as typed ("kuch teekha veg, 300 ke andar, mungfali nahi").

Errors come back as `isError` results whose text starts with a stable code (for example
`ALLERGEN_CONFLICT: ...`) followed by what to do next.

**Add Twiggy as a connector (OAuth, no token):** in Claude, Settings, Connectors, Add custom connector, and
paste the endpoint; ChatGPT works the same way in developer mode. The app registers itself, sends you to
Twiggy to log in and choose Allow, and gets an hour-long token that renews itself. Discovery starts at the
`WWW-Authenticate` header of the 401 (RFC 9728 → RFC 8414); registration is RFC 7591; codes need PKCE S256.
Disconnect any time on the Connect page.

**Or connect a client with a personal token** (replace `twg_...` with your token):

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
| POST | `/api/orders` | `{"confirmation_id","acknowledge","reconfirm_code"}`; places the order (`reconfirm_code` only above ₹2,000, from the `RECONFIRM_REQUIRED` reply) |
| GET | `/api/orders`, `/api/orders/{id}` | List / track (status from the simulator) |
| GET | `/api/orders/{id}/events` | Live tracking as server-sent events: the order now, then whenever it changes |
| POST | `/api/orders/{id}/cancel` | Cancel before cooking starts |
| GET / PUT | `/api/profile` | Read / update city, area, diet, allergies, budget |
| GET | `/api/usual` | The usual order and remembered tastes |
| GET / POST / DELETE | `/api/preferences`, `/api/preferences/{id}` | List / remember / forget a taste (`{"note"}`) |
| GET / POST / DELETE | `/api/tokens` | Personal access tokens for MCP clients |
| POST / DELETE | `/api/group` | Share the cart as a group order / stop sharing |
| GET | `/api/group/{code}` | A friend's view: the host, the menu marked for them, everyone's picks |
| POST | `/api/group/{code}/items` | A friend sets a dish's quantity (`{"dish_id","quantity"}`; 0 removes) |
| GET | `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server` | OAuth discovery for connectors |
| POST | `/api/oauth/register`, `/api/oauth/token` | Client registration (RFC 7591); codes and refresh tokens for tokens |
| GET / DELETE | `/api/oauth/apps`, `/api/oauth/apps/{id}` | Connected apps / disconnect one (signed-in session only) |
| GET | `/api/health` | Liveness and database row counts |

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and profile | ✅ Email/password login (Better Auth), demo and guest access, profile page with diet, allergies, area and budget |
| M2 Commerce API: filters, ETA, carts, lifecycle, closed rules | ✅ Live; smoke-tested after every deploy. Closed restaurants refuse orders; one that opens later takes a scheduled order that waits for the real opening, even at demo speed; a restaurant in another city can be ordered from, with a plain note on how long delivery takes |
| M3 MCP server with confirmation flow | ✅ Live at `/mcp`; checked after every deploy with MCP Inspector (both protocol eras) |
| M4 Genie agent | ✅ Live: orders through our own MCP server, asks one question when needed, edits the cart in conversation ("make it two", "swap it for something less spicy"), shows the bill and waits for "yes" (enforced in code), extra approval above ₹2,000 |
| M5 Guardrails in code | ✅ Server refuses allergens and diet breaks, needs acknowledgement over budget, above ₹2,000 refuses the first `place_order` so the agent must ask again, won't let a dish already on the bill the user is looking at be added again, places one bill per yes (placing retires the user's other bills), and re-checks a bill against the profile when it's placed (address, budget, diet, allergies); injections removed |
| M6 Evals | ✅ All 40 intents plus 8 multi-turn scenarios (4 of them built from mistakes found by hand), graded on database state, in two modes (Genie, and a generic agent with only the MCP server); success, pass^k, violations, tool calls, latency, tokens, cost. Final full run: Genie 41/44 and the generic agent 39/44; Genie has broken no rule in any run. The three fixes that run led to were confirmed in run 9 (Genie 9/9, generic agent 8/9, no violations). See [EVALS.md](EVALS.md) |
| G1 Streaming + tool trace | ✅ Streaming replies, every MCP call shown as it happens with its input and result (refusals in red), how long each reply took, and a server-side audit log of every tool call |
| G2 Preference memory | ✅ "Your usual" from order history and remembered tastes, as MCP tools, in Genie's context, and on the profile page |
| G3 Live tracking | ✅ Server-sent events: the order's progress updates live in the chat, the side panel and the order page, with a live map of the rider on the route from the restaurant to your address |
| Bonus: Hinglish | ✅ Genie answers in Hinglish; the search reads it as typed ("kuch teekha veg, 300 ke andar, mungfali nahi"); "haan, kar do" confirms; an eval scenario orders in Hinglish |
| Bonus: time and weather suggestions | ✅ `suggest_dishes`: the meal of the day in India and live weather at the address (Open-Meteo, no key), safe and within budget, with a reason each; Genie uses it for "something nice" |
| Bonus: voice | ✅ Talk to Genie (browser speech recognition, Indian English) and have replies read aloud as a short gist, in a clear English voice; it says "Confirmed" when the stamp lands and "Order cancelled" when you cancel; spoken yes/no answers the ₹2,000 confirmation |
| Bonus: group orders | ✅ Share the cart; friends add their own dishes, each checked against their own profile; a friend's change after the preview needs a new bill and a new yes |
| Extra: MCP Apps order card | ✅ The bill, cart and order as a Twiggy ticket in Claude, ChatGPT and other MCP Apps hosts |
| Extra: OAuth connector login | ✅ Add Twiggy as a connector: discovery, registration, PKCE login with consent, rotating refresh tokens, disconnect |
| Engineering | ✅ CI on every push (typecheck, lint, 240 tests); migrations and seed on every deploy, then a 25-step live smoke test; rate limits kept in Postgres; secrets only in Vercel and GitHub, none in the repository or its history |

## Documents

- [ARCHITECTURE.md](ARCHITECTURE.md): components, data model, decisions and trade-offs
- [EVALS.md](EVALS.md): how the evals work, the latest results, and the failures they found
- [docs/DATA_NOTES.md](docs/DATA_NOTES.md): traps found in the dataset and what "correct" means per intent
- [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md): notes for the walkthrough: the three topics, numbers, a demo script, likely questions, a code map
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
| 3 | Claude | Built the eval runner: what "correct" means per intent (computed from the data), a scripted user, a Genie driver and a generic MCP-only agent, grading on database state, multi-turn scenarios, a GitHub Actions workflow | 13 unit tests for the grader, scripted user and scenarios; every failing conversation read in the job-log transcripts before being believed (one turned out to be a grader bug) |
| 3 | Claude | Built live tracking over server-sent events (G3) and preference memory (G2) | SSE and memory tests (server and MCP), a live smoke step for the event stream, screenshots of the tracker updating live |
| 3 | Claude | Found in eval run 2 that one "yes" could place a ₹3,410 order through a generic MCP client; moved "ask again above ₹2,000" into the server (`RECONFIRM_REQUIRED`) | Tests at three levels (domain rule, ordering service, Genie end to end through the real `/mcp` route) and a live smoke step after every deploy |
| 3 | Claude | Diagnosed the eval runs' quota failures: logs that name the limit, paced eval calls, a third model in Genie's chain, an honest "out of today's quota" message | A GitHub Actions probe of every model the key can call; the next smoke test, answered by the new model; unit tests for the quota logic |
| 4 | Claude | Hinglish in the search and in Genie's replies | Unit tests on the word list and on search results; eval scenario 104 orders in Hinglish on the live site |
| 4 | Claude | Time and weather suggestions (`suggest_dishes`, Open-Meteo) | Tests for meals, weather kinds, safety and opening hours; a live smoke check that reported the real weather |
| 4 | Claude | Voice in and out with the browser's speech APIs | A Chromium run with a scripted recognizer and synthesizer: words in, sentence sent, reply read aloud, setting remembered |
| 4 | Claude | The MCP Apps order card | An MCP test that reads the resource and the tool metadata; the card rendered in a fake host for a bill, an order and a refusal |
| 4 | Claude | OAuth connector login (metadata, registration, PKCE, tokens, consent, disconnect) | 9 tests on the flows and their failure modes, the routes end to end, a browser run of the whole flow, a live smoke check of discovery |
| 4 | Claude | Group orders with per-eater guardrails | 5 server tests (diet per eater, a friend's change invalidates the bill, closing), and a two-browser run |
| 5 | Claude | Group orders: a "Review the bill" button for the host; friends' pages refresh by themselves and follow the order once it's placed | Server tests for placed, stopped and expired groups; a three-browser run (host and two friends) with the friend's page changing without a reload |
| 5 | Claude | Hardening: rate limits kept in Postgres, a scan of the repository and its whole history for secrets, smoke checks from a fresh browser | 5 rate-limit tests (windows, concurrent requests, failing open) and a local run past each limit; the scan found nothing; the new smoke checks pass live |
| 5 | Claude | A UI pass over every page at desktop and phone sizes: 404 and error pages, the order page's items, the orders list, the landing page's extras | Before-and-after screenshots of every page |
| 5 | Claude | Found while writing the walkthrough notes that "yes but make it two" passed Genie's confirmation check; such messages now count as "not yet" | 11 new cases in the confirmation tests, including the exact phrases the bill's button and the evals send |
| 5 | Claude | Wrote the walkthrough cheat sheet (docs/WALKTHROUGH.md) | Every claim names the file it comes from, so each can be checked against the code; the yes-check bug above came out of that checking |
| 5 | Claude | Read aloud, from Koushik's own testing: a clear US English voice at 1.1×, "Confirmed" when the stamp lands and "Order cancelled" on cancelling, reading stops when you move on, and replies are spoken as a short gist cut from the reply (first and last sentences, dish names, no sizes or prices) | Chromium runs with a stubbed speech engine and a scripted chat stream (voice, speed, the order of "Confirmed" and the reply, stopping on send); 5 tests for the gist, using the replies from his screenshots |
| 5 | Claude | Bills that were never ordered can't pass for orders: the cart beside an order on its way is headed NOT ORDERED YET, a new chat says what's still in the cart, both with Empty cart, and old bills in the chat are greyed out with the reason | A Chromium run: an order on its way plus a leftover cart, the new-chat note, emptying the cart, two bills in one chat |
| 5 | Claude | Genie puts only dishes the user chose in the cart (he said "yes" to seeing a restaurant and got a dish and a bill); changing the city on the profile clears the old street line | The final eval run (run 8) showed the first wording went too far ("which one?" for a dish the user had named), so it was reworded and re-checked in run 9; the street fix by hand in the browser |
| 5 | Claude | A drawn delivery map with the rider moving on the order's timeline (a trace waterfall and an Evals page were also built, then removed on Koushik's request: he wanted only the reply time, and no Evals page) | A Chromium run with a real order on its way, the map captured at each status |
| 5 | Claude | A new look on Koushik's request (no green, something more striking): three looks rendered side by side for him to pick from; he chose saffron and charcoal. A charcoal shop front with a saffron glow for the header, the home page, Genie's welcome (now with a greeting and a steaming bowl) and the login page; a Twiggy tab icon; petals when an order is confirmed | Screenshots of every page at desktop and phone sizes; contrast of each text and colour pair computed (white on the saffron brand 5.6:1, ink on saffron buttons 7.2:1) |
| 5 | Claude | From his testing: restaurants deliver only within their own city, enforced by the server (a cart left over from a city he moved away from could be billed); Genie's starter buttons now fit the person (dishes open, safe and in budget in their city) | A new test, and a test that had been ordering a Hyderabad restaurant to Bengaluru fixed; a browser run moving a guest from Bengaluru to Mumbai |
| 5 | Claude | Ran the final eval (run 8: all 44 conversations, both agents), read every failing transcript, and fixed the three real problems it showed: the server refuses a dish already on a bill the user is looking at (`ALREADY_ON_BILL`), Genie adds a dish the user named instead of asking which, and Genie answers before a slow turn runs out | 4 new tests (205 in all); run 9 re-ran the conversations behind the failures: Genie 9/9, the generic agent 8/9 with no violations, and the new refusal caught the same mistake live |
| 5 | Claude | On Koushik's request, four testing agents on a local copy: one used the MCP server as a careless or adversarial third-party agent would, one went through the site like a person changing their profile mid-order, one checked every page at phone and desktop sizes plus read aloud, and one turned the AI mistakes Koushik found into eval scenarios 105 to 108 | Each reported problem reproduced before it was believed; the new scenarios have 15 tests and first run against the live Genie on 26 Dec |
| 5 | Claude | Fixed what the testing agents found: the city rule became a note (it refused the dataset's own example test, D0001 for a user in another city); one yes places one bill; a bill is re-checked against the profile's address and budget when placed; the cart flags dishes that no longer fit; scheduled orders wait for the real opening; the shared demo account starts each sign-in fresh (profile, notes, cart); twelve screen fixes (small phones, the bill scrolling into view, Genie's own error messages, a reply that stops early, two-step Cancel and Empty cart, read aloud) | 20 new tests (240 in all); the screen fixes checked by 43 browser checks with screenshots at phone and desktop sizes, most of them re-run on a production build |
