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
  the menu. (Reworded after the final eval run showed it went too far: see below.)
- **Changing the city on the profile** now clears the old street line.

### Upgrades in the afternoon, on your request

- **A new look:** you didn't like the green, then the indigo, so three looks were rendered side by
  side and you picked saffron and charcoal. Genie's welcome box got a greeting and a steaming bowl.
- **Live delivery map** on the order page and in Genie's side panel.
- **A trace waterfall and an Evals page** were built and then removed on your request; under each
  reply only the time it took remains.
- **Restaurants deliver only in their own city**, enforced by the server (from your test of moving
  to Mumbai with a Bengaluru cart), and Genie's starter buttons now fit the person. (In the evening the
  refusal became a plain note on the cart and the bill: see the testing agents below.)

### After the final eval run

Run 8 ran all 44 conversations with both agents: Genie 41/44 with no rule broken, the generic agent
39/44. Every failure was read in its transcript; three were real problems, fixed in a9300b4:

- **A "yes" paid for twice the bill** (generic agent, three times): on the yes, it added the dish again
  and placed a new, doubled bill. The server now refuses a dish that's already on the bill the user is
  looking at (`ALREADY_ON_BILL`), so the yes places the bill they saw.
- **Genie asked "which one?"** for "Add one Kadai Paneer" and "Order two Idli Sambar", and kept asking
  after "show me the bill": this morning's "only add what you chose" line, read too strictly. Naming a
  dish now counts as choosing it; Genie adds the closest match and says which.
- **A slow turn ended with no reply**: six searches, 50 s, nothing said. After 30 s Genie's tools are
  now switched off, so it has to answer.

Run 9 re-ran the nine conversations behind those failures: Genie 9/9, the generic agent 8/9 with no
rule broken. On intent 27 the generic agent made the same mistake again: on the yes it tried to add
the dessert a second time, was refused with `ALREADY_ON_BILL`, and placed the ₹100 bill the user had
seen. The runs used up the day's quota of the generic agent's first model, but not the live site's:
the smoke test that followed was answered by Genie's first model as usual.

### Testing agents, in the evening (your request)

Four agents tested the site the way you did by hand, on a local copy (so none of the live site's AI
quota was used): one as the judges' agent using the MCP server carelessly and adversarially, one as a
person changing their profile mid-order, one on phone and desktop sizes and read aloud, and one turning
your AI findings into eval scenarios 105 to 108 for tomorrow's run. Every problem they reported was
reproduced before it was fixed. What changed:

- **The judges' own example would have failed.** The dataset says its tests call `add_to_cart` with
  D0001 (a Bengaluru dosa), and this morning's city rule refused it for a test user anywhere else. A
  restaurant in another city is now allowed, with a plain note on the cart and the bill: how far it is
  and how long delivery would really take ("about 840 km ... about 46 hours").
- **One yes, one order.** Placing a bill retires your other open bills; before, an older bill could
  place a second order once the cart matched it again.
- **A bill is checked against your profile as it is now.** If your address changed since the bill, it
  can't be placed (make a new one); a budget cut since then needs the over-budget OK again; and the cart
  says when a dish in it no longer fits your diet or allergies.
- **Restaurants that open later:** the order waits for the real opening time, even at demo speed, and
  says so ("Waiting for Tiffin Hub 10 to open at 6:00 pm").
- **The shared demo account** starts every sign-in as the README describes it (Asha's profile, no
  notes, an empty cart), and the login page says it's shared.
- **Screens:** the welcome box scrolls on small phones instead of hiding buttons; the bill and the
  approval card come into view when they arrive; Genie's own messages (busy, out of quota) reach you;
  a reply that stops early says so, with Try again; Cancel order and Empty cart ask first (Empty cart
  says it also ends a group order); an open group order isn't called a leftover; read aloud keeps the
  sentence after a short "Sure!" and the arrival time; a few smaller fixes (number formatting, a focus
  ring, long words wrapping, a "for two" starter that fits your allergies and budget).
- **Memory:** "avoid gluten", "no eggs for me" and the like are sent to the profile instead of being
  saved as tastes that enforce nothing.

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

## 6. Code tour: the map and the delivery-area rule

1. **Map.** `GET /api/orders/{id}/map` returns the restaurant's and the order's coordinates (your own
   orders only). `src/components/delivery-map.tsx` scales both into the box (a degree of longitude is
   shortened by cos(latitude)), draws a stepped route, and places the rider with the SVG path's
   `getPointAtLength`, at the share of the way between "out for delivery" and "delivered".
2. **Delivery area.** At first `assertDelivers` in `src/server/cart.ts` refused a restaurant from
   another city in `addToCart` and `previewOrder`. In the evening it became `farAwayNote`, a warning on
   the cart and a note on the bill, because it broke the dataset's own example test (see section 8).

## 7. Code tour: what the final eval run changed

1. `src/server/cart.ts`, `addToCart`: after it finds the user's own line for this dish (`existing`),
   `pendingBill` looks for the newest preview that is unused, unexpired, and has exactly this cart's
   fingerprint. `fingerprintOf` moved here from checkout.ts, so the bill and the check use the same one.
   If there is such a bill, it throws `ALREADY_ON_BILL` with the bill's `confirmation_id` and total,
   before anything is written.
2. Only a dish that's already on the bill is refused. Adding a different dish after the bill is a normal
   edit ("also a lassi"), and the old bill can't be placed after it anyway, because the fingerprint no
   longer matches (`CART_CHANGED_SINCE_PREVIEW`). "Make it two" is `update_cart_item`, which sets the
   quantity and isn't affected.
3. `src/agent/genie.ts`, `answerInTime(startedAt, clock)`: called before every step. Under 30 s it
   returns nothing (the step runs as usual); after that it returns `toolChoice: "none"` plus one line
   for the instructions. The chat route passes the turn's start time. One test uses a fake clock;
   another drives the real agent with a fake model and checks that the late step arrives with tools off.
4. The instruction line in the same file: naming a dish chooses it; with several restaurants or sizes,
   add the closest match and say which. A yes to seeing a restaurant still isn't a choice of dish.

## 8. Code tour: what the testing agents changed

1. `src/server/cart.ts`, `farAwayNote`: one comparison of cities, then the brief's ETA formula for the
   distance. It's a warning on the cart (`OUT_OF_DELIVERY_AREA`) and `delivery_note` on the bill, not a
   refusal. In the same file, `viewCart` adds `NOT_SAFE_FOR_YOU` for any line that `checkDishForUser`
   now rejects (a friend's line is checked against the friend's profile).
2. `src/server/checkout.ts`, `placeOrder`: the warnings to accept are the bill's plus whatever the
   current budget raises; the bill's address is compared with the profile's
   (`ADDRESS_CHANGED_SINCE_PREVIEW`); and after the claim, one UPDATE sets the expiry of the user's other
   unused bills to just before now, so they answer `CONFIRMATION_EXPIRED`.
3. `src/server/orders.ts`, `timelineInput(o, speed)`: the wait for opening is multiplied by the speed,
   which turns it back into real minutes, so only cooking and riding are sped up. `orderView` adds
   `scheduled_for` and `scheduled_note`.
4. `src/server/auth.ts`: a Better Auth `databaseHooks.session.create.after` hook calls
   `resetDemoOnSignIn` (`src/server/users.ts`), which does nothing unless the user is the demo account;
   for the demo account it restores Asha's profile, deletes the notes, empties the cart and ends any group.
5. `src/components/genie/side-panel.tsx`, `ConfirmAction`: the two-step button used for Cancel order and
   Empty cart; focus goes to "Keep it", Escape backs out.
6. `src/components/genie/genie-chat.tsx`: `pinned` remembers from the user's own scrolling whether they
   were at the bottom, so a tall bill no longer looks like "the user scrolled away"; `friendlyError` shows
   the server's plain sentence; `saidNothing` decides when to show "Genie stopped before answering".

## 9. What broke, and what I learned

- **The confirmation check had a hole.** Writing "'yes but make it two' is not a yes" in the notes, I
  checked it against the code, and it was a yes. Writing explanations is a way of testing.
- **The local setup script seemed to hang** when run while the dev server still held the embedded
  database's files. With the server stopped it finishes in about 12 s. Only one process can open an
  embedded database at a time.

- **A fix can overshoot.** The "only add what you chose" line fixed the Dosa Darbar problem and made
  Genie ask "which one?" for dishes people had named. Only the full eval run showed it, which is why it
  runs over every intent and scenario, not just the one that prompted the change.
- **A rule I added for realism broke the dataset's own test.** The city rule came from a real problem
  you found, and it was tested, but nothing checked it against the one thing the dataset says its tests
  will do. An agent told to act like the judges' agent found it in minutes.
- **Testing by a real person found what tests didn't**: an agent choosing a dish for you, a voice too
  slow and then too fast, a leftover cart that looked like a second order. Each was correct code with a
  confusing result. Watching someone use it is a different kind of test.

## 10. Questions to be ready for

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
10. How does the map know where the rider is without any GPS?
11. Why does the delivery-area rule live in the server and not in Genie's instructions?
12. `ALREADY_ON_BILL` refuses only a dish that's already on the bill. Why not refuse every change to the
    cart while a bill is waiting?
13. Why does Genie stop calling tools at 30 s and not at 45 s?
14. The "only add what you chose" line made Genie ask too much. How was that found, and what checks
    that the reworded line didn't bring back the Dosa Darbar problem? (Honest answer: no eval scenario
    covers a yes to seeing a restaurant yet; the line still says it isn't a choice of dish.)
    (Since then, scenario 105 does; it first runs on the 26th.)
15. Why does a restaurant in another city get a note instead of a refusal? What does the dataset's
    README say its tests do?
16. How can one "yes" never place two orders, even when an agent made two bills?
17. Why is the wait for a restaurant that opens later not sped up at demo speed, when everything
    else is?
