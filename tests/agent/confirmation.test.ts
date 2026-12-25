import { describe, expect, it } from "vitest";
import { isExplicitNo, isExplicitYes, placeOrderDecision } from "@/agent/confirmation";
import { mintGenieToken, verifyGenieToken } from "@/server/tokens";

describe("isExplicitYes", () => {
  it.each([
    "yes",
    "Yes, place it!",
    "ok",
    "go ahead",
    "haan",
    "haan kar do",
    "theek hai",
    "ji",
    "Confirm",
    "sounds good",
    // What the bill's button and the evals' scripted user send:
    "Yes, place it. Going over my budget is fine.",
    "Yes, I confirm. Please place the order.",
    "Haan, order kar do.",
  ])("accepts %j", (t) => expect(isExplicitYes(t)).toBe(true));
  it.each(["no", "yes but change the dosa", "wait", "not yet", "nahi", "what's the total?", "", "make it two", "order me a dosa"])(
    "rejects %j",
    (t) => expect(isExplicitYes(t)).toBe(false),
  );
  // A yes that asks for a change isn't a yes to the bill as shown: Genie changes the cart and shows a new bill.
  it.each(["yes but make it two", "yes, make it two", "ok, add a coke", "yes and one more lassi", "sure, without onions", "haan, raita bhi", "haan lekin do kar do", "haan aur ek lassi"])(
    "rejects a yes with a change: %j",
    (t) => expect(isExplicitYes(t)).toBe(false),
  );
  it("recognises explicit no", () => {
    expect(isExplicitNo("No, cancel")).toBe(true);
    expect(isExplicitNo("nahi")).toBe(true);
    expect(isExplicitNo("yes")).toBe(false);
  });
});

describe("placeOrderDecision", () => {
  const preview = { role: "tool", content: [{ type: "tool-result", output: { value: { confirmation_id: "cnf_abc123" } } }] };
  const ask = { role: "user", content: "order me a dosa" };
  const yes = { role: "user", content: [{ type: "text", text: "Yes, place it" }] };

  it("denies an id that no preview in this chat produced", () => {
    expect(placeOrderDecision([ask, preview, yes], { confirmation_id: "cnf_other" }).type).toBe("denied");
  });

  it("denies when the user hasn't said yes after the preview", () => {
    expect(placeOrderDecision([ask, preview], { confirmation_id: "cnf_abc123" }).type).toBe("denied");
    // a "yes" that came before the preview doesn't count
    expect(placeOrderDecision([yes, preview], { confirmation_id: "cnf_abc123" }).type).toBe("denied");
  });

  it("approves after an explicit yes to the preview", () => {
    expect(placeOrderDecision([ask, preview, yes], { confirmation_id: "cnf_abc123" })).toEqual({ type: "approved" });
  });

  describe("above ₹2,000", () => {
    const refusal = { role: "tool", content: [{ type: "tool-result", output: { value: "RECONFIRM_REQUIRED: ... reconfirm_code \"rcf_xyz789\"" } }] };
    const big = { confirmation_id: "cnf_abc123", acknowledge: ["HIGH_VALUE"] };

    it("lets the first call through: the server answers it with RECONFIRM_REQUIRED", () => {
      expect(placeOrderDecision([ask, preview, yes], big)).toEqual({ type: "approved" });
    });

    it("shows an approval card for the call that carries the reconfirm code", () => {
      expect(placeOrderDecision([ask, preview, yes, refusal], { ...big, reconfirm_code: "rcf_xyz789" }).type).toBe("user-approval");
    });

    it("accepts a yes typed after Twiggy asked again, without a second card", () => {
      const again = { role: "user", content: "yes, I confirm" };
      expect(placeOrderDecision([ask, preview, yes, refusal, again], { ...big, reconfirm_code: "rcf_xyz789" })).toEqual({ type: "approved" });
    });

    it("denies a reconfirm code that didn't come from Twiggy in this chat", () => {
      expect(placeOrderDecision([ask, preview, yes], { ...big, reconfirm_code: "rcf_made_up" }).type).toBe("denied");
    });
  });
});

describe("Genie's short-lived MCP tokens", () => {
  it("round-trips, expires, and rejects tampering", () => {
    const now = Date.now();
    const token = mintGenieToken("usr_1", now);
    expect(verifyGenieToken(token, now + 1000)).toBe("usr_1");
    expect(verifyGenieToken(token, now + 11 * 60_000)).toBeNull();
    const [head, sig] = token.split(".");
    expect(verifyGenieToken(`${head}.${sig.slice(0, -2)}xx`, now)).toBeNull();
    const forgedPayload = Buffer.from(JSON.stringify({ u: "usr_admin", exp: now + 60_000 })).toString("base64url");
    expect(verifyGenieToken(`gni_${forgedPayload}.${sig}`, now)).toBeNull();
  });
});
