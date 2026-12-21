# Build plan

India AI Open, Round 2 (AI Engineer, Build). Brief unlocked 21 Dec 2026.
**Deadline: 26 Dec 2026, 11:59 PM IST.** Target: submit by 8 PM IST on the 26th.

## How we're scored (from the contest pages)

- 50% project, 50% a 20-minute AI-run walkthrough of the code. Ranked within the Build level.
- Every requirement scores on its own. Mandatory items count only if they work on the live link.
- Hidden tests connect *their* agent to *our* MCP server (15 tasks: allergen traps, budget traps,
  injected descriptions). So every guardrail lives in the server, not in Genie's prompt.
- The walkthrough asks how the code is structured, what broke and how we fixed it, and where AI helped.
  It specifically asks: why the confirmation id lives in code, how the agent decides to ask versus act,
  and one eval failure plus what changed.
- Organizers read the commit history, so we commit real work every day. No backdating, no drip-feeding.

## Decisions (from the kickoff interview)

| Topic | Decision |
|---|---|
| Stack | TypeScript, one Next.js 16 app on Vercel + Neon Postgres; Drizzle ORM; PGlite locally |
| MCP | `mcp-handler` 2.x + MCP SDK v2: serves both 2026-07-28 and 2025-era clients at `/mcp` |
| Agent | AI SDK 7 + `@ai-sdk/mcp` client calling our own `/mcp` with the user's token |
| LLM | Free only: Gemini free tier, with a fallback chain across free Gemini models |
| Code delivery | GitHub connected to Claude; Claude commits and pushes; Vercel auto-deploys |
| Deploy setup | Done on Day 1 by the user from a guide: Vercel project `palugulla/hackathon`, Neon database via the Vercel integration, function region matched to the database |
| Testing access | The Claude org account can't add allowed domains, so live checks and evals run in GitHub Actions (secret `GOOGLE_GENERATIVE_AI_API_KEY`) and through the browser pane |
| User time | Under 2 hours/day: review daily code-tour notes, deploy clicks, mock walkthroughs |
| Bonus | All four, in this order: Hinglish, time/weather suggestions, voice, group orders (last, optional) |
| Extras | Both, only after the core is solid: MCP Apps order card; OAuth so Twiggy works as a Claude.ai/ChatGPT connector |
| Design | "Excellent": a distinctive, polished look; shown to the user early |
| Walkthrough prep | Daily code-tour notes, a cheat sheet, two mock walkthroughs |

## Day by day

Each day ends with: tests green, commits pushed, `docs/daily/day-N.md` written for the user.

**Day 1 (Mon 21):** foundations.
Scaffold; database schema and migration; seed with validation and injection cleaning; the domain core
(diet, allergens, ETA, opening hours, pricing/budget/₹2,000, confirmation ids, injection filter,
order lifecycle) with tests; dataset trap notes; architecture draft; README skeleton with AI usage log; CI.

**Day 2 (Tue 22):** commerce API, auth, deploy.
Catalog cache and search (filters: cuisine, diet, price, rating, ETA, spice, text, open now), menus,
cart, preview/place with confirmation ids, track/cancel; sign-up/login (Better Auth) with profile
(address, diet, allergens, budget); personal access tokens; `POST /api/eval/token`; Vercel + Neon +
Gemini key set up in the browser pane; production seed; live smoke tests.

**Day 3 (Wed 23):** MCP server and Genie v1.
`/mcp` with the 8 required tools (exact names) plus cart edit/clear and profile tools; typed input and
output schemas; bearer auth; error taxonomy; server instructions; contract tests; check with MCP
Inspector against the live URL. Genie v1: streaming chat, visible tool-call trace, live cart panel,
preview card, code-level confirmation gate. First look at the design.

**Day 4 (Thu 24):** agent quality and evals.
Multi-turn edits ("make it two", "swap the paneer for something less spicy"); ask-vs-act policy; G2
"your usual" memory; G3 live tracking pushed into chat over SSE. Eval runner over all 40 intents
(scripted user, database-state checks, pass^k, tool calls, latency, tokens/cost) plus a "foreign agent"
mode that imitates the hidden tests. Run, fix real failures, record them in EVALS.md, rerun.
README/ARCHITECTURE complete; cheat sheet v1.

**Day 5 (Fri 25):** bonus and extras.
Hinglish; time-of-day/weather suggestions; voice in/out; MCP Apps order card; OAuth connector login;
UI polish; eval rerun; mock walkthrough #1.

**Day 6 (Sat 26):** finish and submit.
Group orders only if all else is green; secret scan; incognito check; final evals; docs; mock
walkthrough #2; submit by 8 PM.

## Scoring map

| Area (points) | Where it's handled |
|---|---|
| Auth and data model (10) | Better Auth sessions, hashed PATs, per-user rows everywhere, Drizzle schema |
| Commerce API (15) | `src/domain` rules + `src/server` services + REST routes; lifecycle simulator |
| MCP server (20) | `/mcp`, typed schemas, bearer auth, confirmation flow, Inspector/Claude/Cursor configs |
| Agent quality (20) | Genie: multi-turn edits, one clarifying question, preview + "yes" gate |
| Guardrails (15) | Server-side diet/allergen checks, budget + ₹2,000 acknowledgements, sanitized catalog |
| Evals (10) | `evals/` runner, honest numbers, failure log |
| Engineering (10) | Live deploy, README, ARCHITECTURE.md, tests, CI |
| Bonus (+30) | Hinglish, suggestions, voice, group orders, MCP Apps card, OAuth connector |
