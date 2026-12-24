# Day 4 (Thu 24 Dec): the bonus features, the order card and connector login

The last feature day. Everything on the list made it, and each piece is live, tested and on its own
commit. Nothing was cut.

## 1. What landed

- **Hinglish** (`src/domain/hinglish.ts`): the search reads Hindi typed in Latin letters, for every
  agent, and Genie answers in Hinglish when you write it. "Haan, kar do" already counted as a yes.
- **Time and weather suggestions** (`suggest_dishes`): "what should I eat right now?" gets dishes for the
  meal of the day and the weather at your address, safe for you and within budget, each with a reason.
- **Voice**: a mic in Genie's composer and "Read aloud" for replies, using only the browser.
- **The MCP Apps order card**: in Claude, ChatGPT and other hosts that support MCP Apps, the bill, the
  cart and the order show up as a Twiggy ticket instead of JSON.
- **OAuth connector login**: add Twiggy in Claude's or ChatGPT's connector settings with just the URL;
  you log in to Twiggy and choose Allow.
- **Group orders**: share your cart; friends add their own dishes, each checked against their own profile.

## 2. Code tour: Hinglish

1. `src/domain/hinglish.ts`, `fromHinglish`: number phrases first ("30 minute mein" before "300 ke
   andar", so a time is never read as a price), then Jain ("bina pyaaz lehsun"), then spice amounts,
   then single words (teekha, chawal, mungfali), then "X nahi" / "bina X" as exclusions, but only for
   things that can be left out of a dish.
2. `src/domain/search.ts`, `searchRestaurants`: translates the query once, at the top; everything after
   is the old English parser. The note "No restaurant is named exactly ..." uses what the user typed.
3. `evals/scenarios.ts`, scenario 104: orders in Hinglish end to end ("Haan, order kar do") and checks
   the dish fits and the reply is Hinglish.

## 3. Code tour: suggestions

1. `src/domain/suggest.ts`: `TAGS` (each of the 46 dishes by meal and weather), `mealAt` (IST hour to
   meal), `suggestDishes` (open now or within two hours, safe, within budget, weather match first, then
   ratings; one of each dish, at most one dessert, at most two per restaurant).
2. `src/server/weather.ts`: Open-Meteo with a 1.5 s timeout, cached 15 minutes per area (2 minutes after
   a failure), `null` when it doesn't answer. `weatherKind` turns the report into rainy, hot, cold or
   pleasant.
3. `src/agent/genie.ts`: for "something nice", Genie calls `suggest_dishes` and offers the dishes as
   tappable options, adding nothing until you pick. The evals' "ask first" intents still pass, because a
   question with options is a question.

## 4. Code tour: voice

`src/components/genie/use-voice.ts`: `useVoiceInput` (one utterance in Indian English, interim words into
the box, the sentence sent when you stop, errors in plain words) and `useSpokenReplies` (the switch,
remembered in the browser, and `say`, which strips markdown and ids and says rupees). `genie-chat.tsx`
reads each finished reply aloud, including a question card's options and the ₹2,000 prompt. A spoken
"yes" goes through the same `isExplicitYes` check as a typed one.

## 5. Code tour: the MCP Apps order card

1. `src/mcp/order-card.ts`: one HTML document. It sends `ui/initialize`, then
   `ui/notifications/initialized`, renders each `ui/notifications/tool-result` as a bill, order or note,
   follows the host's theme and reports its height. Everything is written with `textContent`.
2. `src/mcp/server.ts`: four tools carry `_meta.ui.resourceUri`; the resource is served as
   `text/html;profile=mcp-app`; `MCP_APPS_EXTENSION` advertises `io.modelcontextprotocol/ui`.

## 6. Code tour: OAuth (read in the order a client meets it)

1. `/mcp` without a token answers 401 with `resource_metadata=".../.well-known/oauth-protected-resource/mcp"`
   (`src/app/mcp/route.ts`).
2. That metadata names this site as the authorization server; its metadata lists the endpoints
   (`src/app/.well-known/*`, built in `src/server/oauth.ts`).
3. `POST /api/oauth/register`: the app registers its return address (https, or http to localhost).
4. `/oauth/authorize`: checks the request, makes you log in, shows the app's name and return address.
   Bad client or address: shown on our page, never redirected.
5. `POST /api/oauth/authorize`: same-origin only; validates everything again; issues a 5-minute code.
6. `POST /api/oauth/token`: the code works once (marked used in the same statement that reads it) and
   only with the PKCE verifier; out come an hour-long access token (`tgo_`, MCP only) and a refresh token
   that rotates on every use.
7. The Connect page lists connected apps; Disconnect revokes the grant and every token it issued.

## 7. Code tour: group orders

1. `src/server/group.ts`: `startGroup` (one open link per host, tied to the cart's restaurant),
   `setGuestItem` (a friend's dish, checked against the friend's profile), `groupForGuest` (the friend's
   page), `closeGroup`.
2. `src/server/cart.ts`, `loadCart`: friends' picks join the host's lines with an `owner`;
   `updateCartItem` won't touch them; `clearCart` ends the group.
3. `src/server/checkout.ts`: `assertLinesSafe` checks each line against its owner's profile, and
   `fingerprintOf` includes the owner, so a friend's change after the preview needs a new bill.

## 8. What broke today and how it was fixed

1. **Breakfast suggestions at 8:30 found nothing.** Every kitchen in the dataset opens at 10:00, so "open
   now" left nothing for breakfast. Fix: include restaurants opening within two hours, ranked lower, with
   "opens at 10:00" on each. *Found by the test for morning suggestions.*
2. **The search's "no such restaurant" note lowercased the name you typed,** because it used the
   translated query. Fix: keep what was typed for messages. *Found by an existing search test.*
3. **The order card labelled diet refusals with the wrong code** (`DIET_CONFLICT`; the server says
   `DIET_VIOLATION`). *Found while writing the group order tests.*
4. **mcp-handler's TypeScript options didn't include `extensions`,** although it passes unknown options
   through to the SDK. Fix: pass them as a variable, with a comment, and a test that reads the advertised
   extension back over MCP.
5. **React's lint rule refused JSX built inside try/catch** in the group page. Fix: handle the error as a
   value with `.catch`, then render.
6. **The voice test first talked to the real recognizer:** Chromium has the unprefixed
   `SpeechRecognition`, which the hook prefers. Fix: the test's fake replaces both names.

**Evals after the features** ([run 7](https://github.com/ram-koushik-reddy1305/hackathon/actions/runs/51502448788)):
Genie 9/9 with no rule broken, including the new Hinglish scenario and "something nice" answered with
suggestions; the generic agent 8/9, its miss a made-up confirmation id that the server refused (EVALS.md,
finding 6). The run was kept small because the live site shares the free-tier quota.

## 9. Questions you should be able to answer

1. **How does a connector get a token without the user pasting one?** The 401 points to metadata, the app
   registers itself, sends the user to our consent page, and trades the one-time code plus its PKCE
   verifier for tokens.
2. **What stops another site from using your consent page to steal a code?** The return address must
   exactly match one the app registered; a bad one is shown on our page, never redirected to. The code
   also needs the PKCE verifier that only the app holds, and works once, for five minutes.
3. **Why can a vegetarian host order chicken in a group order?** Because it's the friend's dish: each dish
   is checked against the profile of the person who'll eat it. The host's own cart still refuses it.
4. **What happens if a friend changes their pick after the host saw the bill?** The fingerprint covers
   everyone's lines, so `place_order` fails with `CART_CHANGED_SINCE_PREVIEW`: a new bill and a new yes.
5. **Why is Hinglish handled in the server when Genie's model understands it?** The judges' agent might
   pass the user's words straight into the search; the server should understand them either way.
6. **What if the weather service is down?** Suggestions go by the time of day alone, after at most 1.5 s.
7. **Why isn't the order card a React app?** It must be one self-contained HTML document for the host's
   sandbox; a few lines of postMessage need no bundle, no CDN and no CSP exception.
8. **Does voice send audio to Twiggy?** No: recognition and speech are the browser's.
