/**
 * Latency and quota diagnosis for Genie, run in GitHub Actions (this repo's
 * build box can't reach Gemini). Three parts:
 *   1. The models this key can call.
 *   2. Each model on its own: a plain reply and a tool call, timed, with
 *      which limit ran out when one did.
 *   3. One live Genie turn through /api/chat, every stream chunk timestamped.
 * Usage: GOOGLE_GENERATIVE_AI_API_KEY=... BASE_URL=https://... npx tsx scripts/diagnose.ts
 */
import { google } from "@ai-sdk/google";
import { generateText, isStepCount, tool } from "ai";
import { z } from "zod";
import { failureSummary, modelIds } from "../src/agent/model";

const BASE = (process.env.BASE_URL ?? "https://hackathon-phi-teal.vercel.app").replace(/\/$/, "");

async function timed<T>(fn: () => Promise<T>): Promise<[T | Error, number]> {
  const t = Date.now();
  try {
    return [await fn(), Date.now() - t];
  } catch (e) {
    return [e as Error, Date.now() - t];
  }
}

/** Which models this key can call at all (listing costs no generation quota). */
async function listModels() {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
    headers: { "x-goog-api-key": process.env.GOOGLE_GENERATIVE_AI_API_KEY! },
  });
  if (!res.ok) return console.log(`models.list: HTTP ${res.status}`);
  const { models: list = [] } = (await res.json()) as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> };
  const usable = list.filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /gemini/.test(m.name)).map((m) => m.name.replace("models/", ""));
  console.log(`Models this key can call (${usable.length}): ${usable.join(", ")}\n`);
}

/**
 * Each model on its own: one plain reply, and a tool call if that worked.
 * Errors print which limit ran out (per minute or per day), not just "quota".
 * DIAG_MODELS adds candidates to try beyond Genie's chain.
 */
async function models() {
  const search = tool({
    description: "Search restaurants",
    inputSchema: z.object({ query: z.string() }),
    execute: async () => ({ restaurants: [{ name: "Chaat Hub 1", dish: "Masala Dosa", price: 286 }] }),
  });
  const extra = process.env.DIAG_MODELS?.split(",").map((m) => m.trim()).filter(Boolean) ?? [];
  for (const id of [...new Set([...modelIds(), ...extra])]) {
    const providerOptions = id.startsWith("gemini-3") ? { google: { thinkingConfig: { thinkingLevel: "low" as const } } } : undefined;
    const describe = (r: unknown) =>
      r instanceof Error ? `ERROR ${(r as { statusCode?: number }).statusCode ?? ""} ${failureSummary(r)}` : `ok, ${(r as { usage?: { outputTokens?: number } }).usage?.outputTokens ?? "?"} out tokens`;
    const [plain, ms1] = await timed(() => generateText({ model: google(id), prompt: "Reply with the word OK.", providerOptions, maxRetries: 0 }));
    let line = `${id.padEnd(34)} plain ${String(ms1).padStart(6)} ms (${describe(plain)})`;
    if (!(plain instanceof Error)) {
      const [withTool, ms2] = await timed(() =>
        generateText({ model: google(id), prompt: "Find me a dosa. Use the tool, then answer in one sentence.", tools: { search }, maxRetries: 0, providerOptions, stopWhen: isStepCount(3) }),
      );
      line += `   tool ${String(ms2).padStart(6)} ms (${describe(withTool)})`;
    }
    console.log(line);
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
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    await listModels();
    await models();
  } else console.log("No GOOGLE_GENERATIVE_AI_API_KEY: skipping the direct model timings.");
  await genieTrace();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
