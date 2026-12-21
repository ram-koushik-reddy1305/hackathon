# Twiggy Genie

Order food from any AI assistant, safely. Twiggy is a small food-delivery backend for 6 Indian cities,
a remote **MCP server** that lets Claude, ChatGPT, Cursor or any MCP client search, build a cart and
order, and **Genie**, Twiggy's own chat agent built on the same MCP tools.

Built for India AI Open, Round 2 (AI Engineer, Build).

**Live:** https://hackathon-phi-teal.vercel.app

> Status: **Day 1 of 6.** The domain rules, database and dataset checks are in; the API, MCP server and
> Genie land over the next days. Test logins and eval numbers will appear here.

## Quick start (no accounts needed)

```bash
npm install
npm run db:setup   # creates tables and loads the dataset into an embedded Postgres (.pglite/)
npm test           # 53 tests: rules, dataset traps, injection filter, migration + seed
```

Without `DATABASE_URL` the app uses PGlite (Postgres in WebAssembly), so nothing else is required.
Copy `.env.example` to `.env.local` to point at a real Postgres and an LLM.

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and profile | Planned (Day 2) |
| M2 Commerce API: filters, ETA, carts, lifecycle, closed rules | Rules + simulator done; API Day 2 |
| M3 MCP server with confirmation flow | Confirmation logic done; server Day 3 |
| M4 Genie agent | Day 3–4 |
| M5 Guardrails in code | Diet, allergen, budget, ₹2,000 and injection rules done and tested |
| M6 Evals | Intent feasibility oracle done; runner Day 4 |
| G1 Streaming + tool trace, G2 memory, G3 live tracking | Day 3–4 |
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
