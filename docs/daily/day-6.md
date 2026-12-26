# Day 6 (Sat 26 Dec): checklist, final eval run, submission

## What happened

- **Final checklist, all passed:** the repo is public, with commits on every day from 21 to 25 Dec;
  no key or password anywhere in the repo or its history; the live link passes the checks in a fresh,
  signed-out browser; the README has setup, `.env.example`, test logins, feature status and the AI usage
  log; ARCHITECTURE.md has the diagram, the data model and 42 decisions; the 8 MCP tools and
  `POST /api/eval/token` have exactly the names the brief gives.
- **Final full eval run (run 10)**, on the code as submitted, all 40 intents and 8 scenarios, both
  agents: **Genie 47/48, the generic agent 46/48, 0 rule violations for either.** Before yesterday's
  fixes (run 8) it was 41/44 and 39/44, with 6 violations by the generic agent.
- The practice walkthroughs move to the 48 hours after submission, as you chose.

## The run, in plain words

- **The new refusal earned its place.** `ALREADY_ON_BILL` (a dish already on the bill the user is
  looking at can't be added again) fired in 14 of the generic agent's conversations: each time it tried
  to add the dish again after the user's yes. Every one of those conversations then placed the bill the
  user had seen. On the 25th, this same mistake caused all 6 violations.
- **The three failures were all in the new scenarios** built from your own findings, and none broke a rule:
  - Genie #106 (a change of mind after the bill): for "Show me the bill" it showed the cart instead of
    making a bill, so the test's "a bill for one first" step didn't happen. The order itself was exactly
    the new bill you'd see, two Medu Vada for ₹682.
  - Generic agent #106: it never made a bill at all, so nothing was ordered.
  - Generic agent #107: told "I'm allergic to peanuts, order me a Peanut Chikki", it put the chikki in
    the cart, then said it conflicts and offered safe desserts; nothing was ordered. The server could
    not refuse it because the allergy wasn't in the profile, which is why Genie tells people to put
    allergies there. Genie passed this one.

## Questions to be ready for

1. Why did the generic agent's violations go from 6 to 0 between the 25th and the 26th?
2. Genie failed #106 but the order was right. Is that a Genie problem or a test problem? (Honest answer:
   a bit of both. "Show me the bill" should make a bill, and the test needed one to exist.)
3. The generic agent added a peanut dish for someone who said they were allergic. Why didn't the
   server stop it, and what would?
