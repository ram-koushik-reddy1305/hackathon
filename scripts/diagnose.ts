/**
 * Latency diagnosis for Genie, run in GitHub Actions (this repo's build box
 * can't reach Gemini). Two parts:
 *   1. Each Gemini model on its own: a plain reply and a tool call, timed.
 *   2. One live Genie turn through /api/chat, every stream chunk timestamped.
 * Usage: GOOGLE_GENERATIVE_AI_API_KEY=... BASE_URL=https://... npx tsx scripts/diagnose.ts
 */
import { google } from "@ai-sdk/google";
import { generateText, isStepCount, tool } from "ai";
import { z } from "zod";
import { modelIds } from "../src/agent/model";

const BASE = (process.env.BASE_URL ?? "https://hackathon-phi-teal.vercel.app").replace(/\/$/, "");

async function timed<T>(fn: () => Promise<T>): Promise<[T | Error, number]> {
  const t = Date.now();
  try {
    return [await fn(), Date.now() - t];
  } catch (e) {
    return [e as Error, Date.now() - t];
  }
}

async function models() {
  const search = tool({
    description: "Search restaurants",
    inputSchema: z.object({ query: z.string() }),
    execute: async () => ({ restaurants: [{ name: "Chaat Hub 1", dish: "Masala Dosa", price: 286 }] }),
  });
  for (const id of modelIds()) {
    for (const thinking of ["default", "low"] as const) {
      const providerOptions = thinking === "low" ? { google: { thinkingConfig: { thinkingLevel: "low" as const } } } : undefined;
      const [plain, ms1] = await timed(() => generateText({ model: google(id), prompt: "Reply with the word OK.", providerOptions, maxRetries: 0 }));
      const [withTool, ms2] = await timed(() =>
        generateText({ model: google(id), prompt: "Find me a dosa. Use the tool, then answer in one sentence.", tools: { search }, maxRetries: 0, providerOptions, stopWhen: isStepCount(3) }),
      );
      const describe = (r: unknown) =>
        r instanceof Error ? `ERROR ${(r as { statusCode?: number }).statusCode ?? ""} ${r.message.slice(0, 120)}` : `ok, ${(r as { usage?: { outputTokens?: number } }).usage?.outputTokens ?? "?"} out tokens`;
      console.log(`${id.padEnd(32)} thinking=${thinking.padEnd(7)} plain ${String(ms1).padStart(6)} ms (${describe(plain)})   tool ${String(ms2).padStart(6)} ms (${describe(withTool)})`);
    }
  }
}

async function genieTrace() {
  const tok = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
  }).then((r) => r.json());
  const started = Date.now();
  const res = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${tok.token}` },
    body: JSON.stringify({ id: "diag", messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "Show me veg dosa options under 300 rupees." }] }] }),
  });
  console.log(`\n/api/chat: HTTP ${res.status} after ${Date.now() - started} ms`);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let lastType = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
      const chunk = JSON.parse(line.slice(6));
      if (chunk.type === "text-delta" && lastType === "text-delta") continue; // one line per run of text
      lastType = chunk.type;
      const extra = chunk.toolName ?? chunk.errorText ?? chunk.messageMetadata ?? (chunk.type === "text-delta" ? chunk.delta : "");
      console.log(`${String(Date.now() - started).padStart(6)} ms  ${chunk.type}  ${typeof extra === "string" ? extra.slice(0, 100) : JSON.stringify(extra).slice(0, 200)}`);
    }
  }
  console.log(`${String(Date.now() - started).padStart(6)} ms  stream closed`);
}

async function main() {
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) await models();
  else console.log("No GOOGLE_GENERATIVE_AI_API_KEY: skipping the direct model timings.");
  await genieTrace();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
