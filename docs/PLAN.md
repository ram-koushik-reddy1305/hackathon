# Build plan

India AI Open, Round 2 (AI Engineer, Build). Brief unlocked 21 Dec 2026.
**Deadline: 26 Dec 2026, 11:59 PM IST.** Target: feature-complete on the 24th, submit by 2 PM IST on the 26th.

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

Rescheduled on Day 2 at the user's request: **feature-complete by Thursday 24**, Friday for polish and
walkthrough prep, Saturday as buffer and submission. Possible because the MCP server landed a day early.
Each day ends with tests green, commits pushed, and `docs/daily/day-N.md` written for the user.

**Day 1 (Mon 21), done:** foundations. Scaffold, schema and migration, validated seed with injection
cleaning, the domain rules with tests, dataset notes, architecture draft, CI.

**Day 2 (Tue 22), done:** commerce API, auth, `/api/eval/token`, deploy pipeline with live smoke tests,
**the MCP server** (moved up from Day 3), and **Genie v1 with the full design**: landing, login and
signup (demo and guest access), profile, Connect (tokens and client configs), orders and tracking;
streaming chat through our own `/mcp`, visible tool-call trace, live cart panel, the bill as a ticket,
the code-level confirmation gate, and a model chain tuned from live measurements. The live smoke test
now includes a full Genie turn.

**Day 3 (Wed 23), done:** agent quality and evals. Multi-turn edits ("make it two", "swap the paneer for
something less spicy") covered by eval scenarios; G2 "your usual" memory; G3 live tracking pushed into
chat over SSE. Eval runner over all 40 intents and 3 scenarios in GitHub Actions (scripted user,
database-state checks, pass^k, tool calls, latency, tokens/cost) plus a generic-agent mode that imitates
the hidden tests. Failures found and fixed: "ask again above ₹2,000" moved into the server, a grader
bug, and the evals using up the free tier's daily quota (500 requests per lite model per day, shared
with the live Genie). See EVALS.md.

**Day 4 (Thu 24), done:** Hinglish; time-of-day and weather suggestions; voice in and out; the MCP Apps
order card; OAuth connector login for Claude.ai and ChatGPT; group orders by shared link. All six shipped,
tested and live; nothing was cut. Eval run 7: Genie 9/9 including a Hinglish scenario. See
docs/daily/day-4.md.

**Day 5 (Fri 25), done:** feature freeze. UI polish; hardening (rate limits, secret scan of repo and
history, fresh-browser checks, exact names); fixes from Koushik's own testing (read aloud, bills vs
orders, the delivery-area rule) and a new look; the final full eval run (run 8: Genie 41/44, the
generic agent 39/44), whose three real problems were fixed and confirmed in run 9 (9/9 and 8/9, no
violations); README, ARCHITECTURE.md and EVALS.md finished; walkthrough cheat sheet. Mock AI
walkthrough #1 is ready whenever Koushik is free. See docs/daily/day-5.md.

**Day 6 (Sat 26), done:** final checklist passed; the practice walkthroughs moved to the 48 hours after submission, as Koushik chose; final full eval run (run 10: Genie 47/48, generic agent 46/48, 0 violations); submitted. See docs/daily/day-6.md.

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
