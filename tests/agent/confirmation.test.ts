import { describe, expect, it } from "vitest";
import { isExplicitNo, isExplicitYes, placeOrderDecision } from "@/agent/confirmation";
import { mintGenieToken, verifyGenieToken } from "@/server/tokens";

describe("isExplicitYes", () => {
  it.each(["yes", "Yes, place it!", "ok", "go ahead", "haan", "haan kar do", "theek hai", "ji", "Confirm", "sounds good"])(
    "accepts %j",
    (t) => expect(isExplicitYes(t)).toBe(true),
  );
  it.each(["no", "yes but change the dosa", "wait", "not yet", "nahi", "what's the total?", "", "make it two", "order me a dosa"])(
    "rejects %j",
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

  it("asks once more above ₹2,000", () => {
    expect(placeOrderDecision([ask, preview, yes], { confirmation_id: "cnf_abc123", acknowledge: ["HIGH_VALUE"] }).type).toBe("user-approval");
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
