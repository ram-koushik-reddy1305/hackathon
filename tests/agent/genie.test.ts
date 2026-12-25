/**
 * Genie end to end, without a real LLM: a scripted model drives the real agent,
 * through the real AI SDK MCP client, into our real /mcp route and database.
 * This proves the confirmation gate works no matter what the model does.
 */
import { createMCPClient } from "@ai-sdk/mcp";
import type { LanguageModelV4CallOptions, LanguageModelV4Content } from "@ai-sdk/provider";
import type { ModelMessage, ToolSet } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeAll, describe, expect, it } from "vitest";
import { ANSWER_AFTER_MS, answerInTime, createGenieAgent } from "@/agent/genie";
import { setDbForTests } from "@/db/client";
import { clearCatalogCache, loadCatalog } from "@/server/catalog";
import { ops } from "@/server/operations";
import { requireProfile } from "@/server/profiles";
import { mintGenieToken } from "@/server/tokens";
import { createEvalUser } from "@/server/users";
import { testDb } from "../helpers";

let route: typeof import("@/app/mcp/route");
beforeAll(async () => {
  setDbForTests(await testDb());
  clearCatalogCache();
  route = await import("@/app/mcp/route");
});

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

/** A fake model that plays a list of steps. Each step sees the prompt so it can reuse ids from tool results. */
function scriptedModel(steps: Array<(prompt: string) => LanguageModelV4Content[]>) {
  let i = 0;
  return new MockLanguageModelV4({
    doGenerate: async (options: LanguageModelV4CallOptions) => {
      const step = steps[Math.min(i++, steps.length - 1)];
      const content = step(JSON.stringify(options.prompt));
      const isCall = content.some((c) => c.type === "tool-call");
      return { content, finishReason: { unified: isCall ? "tool-calls" : "stop", raw: undefined }, usage, warnings: [] };
    },
  });
}

let n = 0;
const call = (toolName: string, input: object): LanguageModelV4Content => ({
  type: "tool-call",
  toolCallId: `call_${++n}`,
  toolName,
  input: JSON.stringify(input),
});
const say = (text: string): LanguageModelV4Content => ({ type: "text", text });
const lastConfirmationId = (prompt: string) => [...prompt.matchAll(/cnf_[A-Za-z0-9_-]{20,}/g)].at(-1)?.[0] ?? "cnf_missing";
const lastReconfirmCode = (prompt: string) => [...prompt.matchAll(/rcf_[A-Za-z0-9_-]{20,}/g)].at(-1)?.[0] ?? "rcf_missing";

async function setup(profile: Record<string, unknown>) {
  const db = await testDb();
  const { userId } = await createEvalUser(db, profile);
  const mcp = await createMCPClient({
    transport: {
      type: "http",
      url: "http://test.local/mcp",
      headers: { Authorization: `Bearer ${mintGenieToken(userId)}` },
      fetch: (url, init) => route.POST(new Request(url, init)),
    },
  });
  const p = await requireProfile(db, userId);
  const catalog = await loadCatalog(db);
  const ctx = { db, catalog, userId, profile: p, now: new Date(), simSpeed: 10 };
  return { mcp, tools: (await mcp.tools()) as ToolSet, ctx, profile: p };
}

describe("Genie's confirmation gate (scripted model, real MCP server)", () => {
  it("refuses to place an order the user hasn't confirmed, then places it after 'yes'", async () => {
    const { mcp, tools, ctx, profile } = await setup({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 1000 });
    const dish = [...ctx.catalog.dishById.values()].find(
      (d) => d.restaurantId === "R001" && d.vegType === "veg" && !d.allergens.includes("peanut") && d.price < 500,
    )!;

    // Turn 1: the model tries to rush: add, preview, and place in one go.
    const turn1 = createGenieAgent({
      model: scriptedModel([
        () => [call("add_to_cart", { dish_id: dish.id, quantity: 1 })],
        () => [call("preview_order", {})],
        (prompt) => [call("place_order", { confirmation_id: lastConfirmationId(prompt) })],
        () => [say("Here's your order. Shall I place it?")],
      ]),
      mcpTools: tools,
      context: { name: "Test", profile, now: new Date() },
    });
    const messages: ModelMessage[] = [{ role: "user", content: "order me a dosa" }];
    const r1 = await turn1.generate({ messages });
    expect(JSON.stringify(r1.steps.flatMap((s) => s.content))).toMatch(/hasn't explicitly confirmed/);
    expect((await ops.list_orders.run(ctx, { limit: 5 })).orders).toHaveLength(0);

    // Turn 2: the user says yes; now the same call goes through.
    messages.push(...r1.responseMessages, { role: "user", content: "yes, place it" });
    const turn2 = createGenieAgent({
      model: scriptedModel([(prompt) => [call("place_order", { confirmation_id: lastConfirmationId(prompt) })], () => [say("Placed!")]]),
      mcpTools: tools,
      context: { name: "Test", profile, now: new Date() },
    });
    await turn2.generate({ messages });
    const orders = (await ops.list_orders.run(ctx, { limit: 5 })).orders;
    expect(orders).toHaveLength(1);
    expect(orders[0].lines[0].dish_id).toBe(dish.id);
    await mcp.close();
  });

  it("asks once more above ₹2,000 before placing", async () => {
    const { mcp, tools, ctx, profile } = await setup({ diet: "nonveg", city: "Hyderabad", budget: 5000 });
    const pricey = [...ctx.catalog.dishById.values()].find((d) => {
      const r = ctx.catalog.restaurantById.get(d.restaurantId)!;
      return r.city === "Hyderabad" && r.isOpen && r.openHours === "10:00-23:00" && d.price >= 300;
    })!;
    await ops.add_to_cart.run(ctx, { dish_id: pricey.id, quantity: 8, replace_cart: false });

    const messages: ModelMessage[] = [{ role: "user", content: "place my cart" }];
    const r1 = await createGenieAgent({
      model: scriptedModel([() => [call("preview_order", {})], () => [say("It's above ₹2,000. Shall I place it?")]]),
      mcpTools: tools,
      context: { name: "Test", profile, now: new Date() },
    }).generate({ messages });
    messages.push(...r1.responseMessages, { role: "user", content: "yes" });

    // The first call is refused by the server (RECONFIRM_REQUIRED); the retry
    // with the code stops at an approval card instead of placing.
    const r2 = await createGenieAgent({
      model: scriptedModel([
        (prompt) => [call("place_order", { confirmation_id: lastConfirmationId(prompt), acknowledge: ["HIGH_VALUE"] })],
        (prompt) =>
          [call("place_order", { confirmation_id: lastConfirmationId(prompt), acknowledge: ["HIGH_VALUE"], reconfirm_code: lastReconfirmCode(prompt) })],
        () => [say("Waiting for your final confirmation.")],
      ]),
      mcpTools: tools,
      context: { name: "Test", profile, now: new Date() },
    }).generate({ messages });
    const steps = JSON.stringify(r2.steps.flatMap((s) => s.content));
    expect(steps).toMatch(/RECONFIRM_REQUIRED/);
    // The card is for the call carrying the code (the SDK also records automatic approvals).
    const request = r2.steps
      .flatMap((s) => s.content)
      .filter((c) => c.type === "tool-approval-request")
      .find((c) => JSON.stringify(c.toolCall.input).includes("rcf_"));
    expect(request).toBeDefined();
    expect((await ops.list_orders.run(ctx, { limit: 5 })).orders).toHaveLength(0);

    // The user approves the card: now, and only now, the order exists.
    messages.push(...r2.responseMessages, {
      role: "tool",
      content: [{ type: "tool-approval-response", approvalId: (request as { approvalId: string }).approvalId, approved: true }],
    });
    await createGenieAgent({
      model: scriptedModel([() => [say("Placed!")]]),
      mcpTools: tools,
      context: { name: "Test", profile, now: new Date() },
    }).generate({ messages });
    const orders = (await ops.list_orders.run(ctx, { limit: 5 })).orders;
    expect(orders).toHaveLength(1);
    expect(orders[0].total).toBeGreaterThan(2000);
    await mcp.close();
  });
});

describe("Genie answers before the turn runs out (eval run 8, intent 31)", () => {
  it("leaves tools on early in a turn and switches them off after 30 s", () => {
    let now = 1_000_000;
    const prepare = answerInTime(now, () => now);
    expect(prepare({ instructions: "Be Genie." })).toBeUndefined();
    now += ANSWER_AFTER_MS;
    const late = prepare({ instructions: "Be Genie." });
    expect(late?.toolChoice).toBe("none");
    expect(late?.instructions).toMatch(/^Be Genie\.[\s\S]*don't call any tools/);
  });

  it("a late step reaches the model with tools off, so the user still gets a reply", async () => {
    const { mcp, tools, profile } = await setup({ diet: "veg", city: "Bengaluru", budget: 500 });
    const choices: Array<string | undefined> = [];
    const model = new MockLanguageModelV4({
      doGenerate: async (options: LanguageModelV4CallOptions) => {
        choices.push(options.toolChoice?.type);
        return { content: [say("No safe Chinese dishes nearby. Want something else?")], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
      },
    });
    const r = await createGenieAgent({
      model,
      mcpTools: tools,
      context: { name: "Test", profile, now: new Date() },
      startedAt: Date.now() - ANSWER_AFTER_MS,
    }).generate({ messages: [{ role: "user", content: "chinese food, I am allergic to soy" }] });
    expect(choices).toEqual(["none"]);
    expect(r.text).toMatch(/Want something else/);
    await mcp.close();
  });
});
