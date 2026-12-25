# Day 5 (Fri 25 Dec): feature freeze, hardening and walkthrough notes

No new features today. The work was finishing what exists, making it harder to break, and getting
ready to explain it.

## 1. What landed

- **Group orders, finished** (promised on Day 4): a "Review the bill" button in the friends box, and a
  friend's page that keeps itself current: other friends' picks while the group is open, then "Asha
  placed the order" with the status and arrival time, instead of only "closed".
- **Rate limits** on Genie, `/mcp`, the test-user endpoint and app registration, kept in Postgres.
- **A secret scan** of the repository and all 55 commits of its history: nothing found. `.env.example`
  now lists the optional settings too.
- **Smoke checks from a fresh browser**: the public pages open with no cookies, and Genie sends a
  visitor without a session to the login page, as an incognito window would see it.
- **A UI pass** over every page at desktop and phone widths: a branded 404 and error page, the order
  page lists what was ordered, the orders list keeps its columns, the landing page names the extras.
- **A guardrail bug, found while writing the walkthrough notes**: "yes but make it two" passed Genie's
  confirmation check. Fixed (below).
- **docs/WALKTHROUGH.md**: the cheat sheet for the walkthrough.

### Later, from your own testing

- **Read aloud:** a clear US English voice at 1.1×, "Confirmed" as the stamp lands and "Order
  cancelled" when you cancel from the ticket, reading stops the moment you send anything, and replies
  are spoken as a short gist instead of word for word.
- **Bills vs orders:** a bill you never confirmed leaves its dishes in the cart, and the cart survives
  a new chat. The screen now says so: NOT ORDERED YET on the cart beside an order, a note in a new chat,
  Empty cart in both, and old bills greyed out with the reason.
- **Genie added a dish you hadn't chosen** after "yes proceed" to "Would you like to check out Dosa
  Darbar?". Its instructions now allow adding only dishes you chose; a yes to seeing a restaurant gets
  the menu.
- **Changing the city on the profile** now clears the old street line.

### Upgrades in the afternoon, on your request

- **A new look:** indigo, marigold and rani pink instead of green, with a bandhani-dotted awning.
- **Agent trace** under every Genie reply, opening into a waterfall of steps and tool calls.
- **Live delivery map** on the order page and in Genie's side panel.
- **An Evals page** on the site, built from the eval run's own log.

## 2. Code tour: a group order after "yes"

1. `src/server/checkout.ts`, `placeOrder`: after the order row exists and before the cart is cleared,
   `markGroupPlaced` closes the host's open group for that restaurant and records the order id.
2. `src/server/group.ts`, `markGroupPlaced`: one UPDATE, only for a group that is still open and
   unexpired. Because it sets `closed_at`, the `closeGroup` that `clearCart` runs next finds nothing
   open, so the friends' picks are kept for their pages.
3. `groupForGuest` works out the state (`open`, `placed`, `stopped`, `expired`) and, once placed,
   reads the order and returns only its status, times and timeline. The bill, the address line and the
   order id stay the host's.
4. `src/components/group-picker.tsx`: polls the group every 10 s while open and every 20 s until
   delivery, skipping hidden tabs. A counter of your own edits stops a refresh that started before
   your click from undoing it on screen.

## 3. Code tour: rate limits

`src/server/rate-limit.ts`, `hit`: the window start is the time rounded down to the window size. One
`INSERT … ON CONFLICT (key) DO UPDATE` either creates the row with count 1 or, for the same window,
adds 1; a new window resets it to 1. `RETURNING count` gives the number for this request in the same
statement, so two requests at once can't both see the old count. `check` catches a database error and
lets the request through; `enforce` turns "over the limit" into a 429 with `Retry-After`. The MCP route
checks after `withMcpAuth` has put the user on the request.

## 4. Code tour: a yes that asks for a change

`src/agent/confirmation.ts`: `isExplicitYes` already refused messages with "no", "wait" or "change".
It now also refuses words that ask for something different (`CHANGE`: but, add, also, more, without,
instead, aur, bhi, lekin and a few more). So "yes but make it two" goes back to the model as "not
confirmed yet", which changes the cart and shows a new bill. The tests pin the exact phrases the bill's
button and the evals' scripted user send, so those still count.

## 5. Code tour: the spoken gist

`src/components/genie/use-voice.ts`, `gist`: walks the reply line by line, keeping its order. A list
line (`- `, `* `, `1. `) contributes only the dish name, cut at the first comma, colon, spaced dash, bracket or ₹.
Other lines are split into sentences at `. ! ?` followed by a space (so "4.5" stays whole), with
bracketed bits like "(Large)" or "(₹272)" removed. Two sentences or fewer are kept whole; more, and only
the first and last are kept. `spokenOptions` does the same for tappable options, keeping a size only
when two options would sound the same. `genie-chat.tsx`, `spokenReply`, puts these together, and the
"Confirmed" effect runs before the reply reader so the reply queues behind it.

## 6. Code tour: the trace, the map and the evals page

1. **Trace.** `src/app/api/chat/route.ts`: `messageMetadata` is called for every part of the stream.
   `traceRecorder` (`src/agent/trace.ts`) notes each tool call and result, and on `finish-step` reads the
   SDK's own numbers: `performance.stepTimeMs`, `responseTimeMs` and `toolExecutionMs` per tool call.
   It returns the run so far, which goes out as metadata keyed by when the request started.
   `src/components/genie/trace.tsx` draws it: bars placed by start time and width by duration, with the
   number beside each bar.
2. **Map.** `GET /api/orders/{id}/map` returns the restaurant's and the order's coordinates (your own
   orders only). `src/components/delivery-map.tsx` scales both into the box (a degree of longitude is
   shortened by cos(latitude)), draws a stepped route, and places the rider with the SVG path's
   `getPointAtLength`, at the share of the way between "out for delivery" and "delivered".
3. **Evals page.** `evals/publish.ts <log>` collects the TRANSCRIPT lines into
   `src/data/evals-latest.json`; `src/app/evals/page.tsx` imports it, and `summarize` in
   `src/lib/eval-results.ts` uses the same formulas as the run's report.

## 7. What broke, and what I learned

- **The confirmation check had a hole.** Writing "'yes but make it two' is not a yes" in the notes, I
  checked it against the code, and it was a yes. Writing explanations is a way of testing.
- **The local setup script seemed to hang** when run while the dev server still held the embedded
  database's files. With the server stopped it finishes in about 12 s. Only one process can open an
  embedded database at a time.

- **Testing by a real person found what tests didn't**: an agent choosing a dish for you, a voice too
  slow and then too fast, a leftover cart that looked like a second order. Each was correct code with a
  confusing result. Watching someone use it is a different kind of test.

## 8. Questions to be ready for

1. Why does `markGroupPlaced` run before `clearCart`, and what would go wrong the other way round?
2. Why are the rate limits in Postgres and not in memory? What happens if that query fails?
3. Why is the `/mcp` limit 600 a minute when an agent makes about 10 calls a task?
4. What can a friend see about the host's order, and why not more?
5. Why is "yes but make it two" refused even though it contains "yes"? What does it cost?
6. How would you know if a secret had been committed and then deleted in a later commit?
7. Why does a new chat keep the cart instead of emptying it?
8. Why is the spoken summary built in code and not by asking the model for one?
9. Genie's "only add what the user chose" is an instruction, not code. What does guarantee that nothing
   unwanted is ordered?
10. The trace has no timers around tool calls. Where do its durations come from?
11. How does the map know where the rider is without any GPS?
12. How can someone check that the Evals page isn't typed by hand?
