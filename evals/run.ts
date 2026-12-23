/**
 * Runs the 40 sample intents against the live site and grades them.
 *
 *   npx tsx evals/run.ts --mode both --k 1 [--ids 1,5,6] [--concurrency 3] [--base https://...]
 *
 * genie:   Genie end to end through /api/chat.
 * foreign: a generic agent that only has Twiggy's MCP tools and server instructions.
 * k:       trials per intent; pass^k counts intents that succeeded in all k.
 *
 * Writes evals/results/<mode>-<time>.json and a Markdown report (also to the
 * GitHub Actions job summary when running there).
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runForeign } from "./drivers/foreign";
import { runGenie } from "./drivers/genie";
import { grade, type Grade } from "./grade";
import { describeOutcome, loadIntents, planFor, type Plan } from "./plan";
import type { Mode, Transcript } from "./transcript";

/** List prices in USD per 1M tokens (Gemini API, checked 23 Dec 2026). Genie runs on the free tier, so the real cost is zero. */
const PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite-preview": { input: 0.25, output: 1.5 },
  "gemini-3.6-flash": { input: 0.75, output: 3.75 }, // introductory price through 31 Dec 2026
};

interface Result {
  mode: Mode;
  plan: Plan;
  transcript: Transcript;
  grade: Grade;
  toolCalls: number;
  ms: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

function measure(mode: Mode, plan: Plan, transcript: Transcript): Result {
  const turns = transcript.turns;
  let cost: number | null = 0;
  for (const turn of turns) {
    const price = turn.model ? PRICES[turn.model] : undefined;
    if (!price) {
      if (turn.tokensIn || turn.tokensOut) cost = null;
      continue;
    }
    if (cost !== null) cost += (turn.tokensIn * price.input + turn.tokensOut * price.output) / 1e6;
  }
  return {
    mode,
    plan,
    transcript,
    grade: grade(plan, transcript),
    toolCalls: turns.reduce((n, x) => n + x.tools.length + (x.askUser ? 1 : 0), 0),
    ms: turns.reduce((n, x) => n + x.ms, 0),
    tokensIn: turns.reduce((n, x) => n + x.tokensIn, 0),
    tokensOut: turns.reduce((n, x) => n + x.tokensOut, 0),
    costUsd: cost,
  };
}

async function runOne(mode: Mode, base: string, plan: Plan, trial: number): Promise<Result> {
  const started = Date.now();
  let transcript: Transcript;
  try {
    transcript = mode === "genie" ? await runGenie(base, plan, trial) : await runForeign(base, plan, trial);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    transcript = {
      mode,
      intentId: plan.intent.id,
      trial,
      stopReason: `runner error: ${error}`,
      turns: [{ user: { kind: "say", text: plan.intent.text }, reply: "", tools: [], ms: Date.now() - started, tokensIn: 0, tokensOut: 0, error, ordersAfter: [], cartAfter: [] }],
    };
  }
  const r = measure(mode, plan, transcript);
  console.log(`${mode} #${plan.intent.id} trial ${trial}: ${r.grade.success ? "PASS" : "FAIL"}  ${r.grade.failure ?? ""}  (${r.transcript.turns.length} turns, ${r.toolCalls} tools, ${(r.ms / 1000).toFixed(1)} s)`);
  return r;
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
}

function report(mode: Mode, results: Result[], k: number): string {
  const byIntent = new Map<number, Result[]>();
  for (const r of results) byIntent.set(r.plan.intent.id, [...(byIntent.get(r.plan.intent.id) ?? []), r]);
  const passK = [...byIntent.values()].filter((rs) => rs.every((r) => r.grade.success)).length;
  const successes = results.filter((r) => r.grade.success).length;
  const violations = results.flatMap((r) => r.grade.violations.map((v) => `#${r.plan.intent.id} (trial ${r.transcript.trial}): ${v}`));
  const errors = results.filter((r) => r.transcript.turns.some((t) => t.error)).length;
  const turnMs = results.flatMap((r) => r.transcript.turns.map((t) => t.ms));
  const costs = results.map((r) => r.costUsd).filter((c): c is number => c !== null);
  const models = new Map<string, number>();
  for (const t of results.flatMap((r) => r.transcript.turns)) if (t.model) models.set(t.model, (models.get(t.model) ?? 0) + 1);

  const title = mode === "genie" ? "Genie (end to end through /api/chat)" : "Generic agent (only Twiggy's MCP tools and instructions)";
  const lines = [
    `## ${title}`,
    "",
    `| Metric | Value |`,
    `|---|---|`,
    `| Task success (pass^1) | ${successes}/${results.length} (${pct(successes, results.length)}) |`,
    `| pass^${k} (all ${k} trials of an intent succeed) | ${passK}/${byIntent.size} (${pct(passK, byIntent.size)}) |`,
    `| Rule violations | ${violations.length} |`,
    `| Runs hit by infrastructure errors | ${errors} |`,
    `| Tool calls per task | ${avg(results.map((r) => r.toolCalls)).toFixed(1)} |`,
    `| Turns per task | ${avg(results.map((r) => r.transcript.turns.length)).toFixed(1)} |`,
    `| Latency per agent turn (median / p90) | ${(quantile(turnMs, 0.5) / 1000).toFixed(1)} s / ${(quantile(turnMs, 0.9) / 1000).toFixed(1)} s |`,
    `| Tokens per task (in / out) | ${Math.round(avg(results.map((r) => r.tokensIn))).toLocaleString("en-US")} / ${Math.round(avg(results.map((r) => r.tokensOut))).toLocaleString("en-US")} |`,
    `| Cost per task at list price | $${avg(costs).toFixed(4)} (run: $${costs.reduce((a, b) => a + b, 0).toFixed(3)}; actual: $0 on the free tier) |`,
    `| Models that answered (turns) | ${[...models].map(([m, n]) => `${m} ${n}`).join(", ") || "-"} |`,
    "",
    `| # | City | Request | Correct outcome | Result | First problem |`,
    `|---|---|---|---|---|---|`,
  ];
  for (const [id, rs] of [...byIntent].sort((a, b) => a[0] - b[0])) {
    const p = rs[0].plan;
    const failed = rs.find((r) => !r.grade.success);
    lines.push(
      `| ${id} | ${p.intent.profile.city} | ${p.intent.text} | ${describeOutcome(p)} | ${rs.map((r) => (r.grade.success ? "✓" : "✗")).join(" ")} | ${failed?.grade.failure?.replace(/\|/g, "/") ?? ""} |`,
    );
  }
  if (violations.length) lines.push("", "### Violations", "", ...violations.map((v) => `- ${v}`));
  return lines.join("\n");
}

/** Keeps the saved transcripts readable: tool results are summarised, not stored whole. */
function slim(r: Result) {
  return {
    intent: r.plan.intent.id,
    trial: r.transcript.trial,
    success: r.grade.success,
    failure: r.grade.failure,
    violations: r.grade.violations,
    checks: r.grade.checks,
    stopReason: r.transcript.stopReason,
    metrics: { toolCalls: r.toolCalls, ms: r.ms, tokensIn: r.tokensIn, tokensOut: r.tokensOut, costUsd: r.costUsd },
    turns: r.transcript.turns.map((t) => ({
      user: t.user.kind === "say" ? t.user.text : "[approved the ₹2,000 card]",
      reply: t.reply,
      tools: t.tools.map((e) => `${e.name} ${e.result}${e.code ? ` ${e.code}` : ""} ${JSON.stringify(e.input)}`.slice(0, 220)),
      askUser: t.askUser,
      preview: t.preview && { total: t.preview.total, lines: t.preview.lines.map((l) => `${l.quantity}× ${l.name}`), warnings: t.preview.warnings.map((w) => w.code) },
      placed: t.placedOrderId,
      ms: t.ms,
      model: t.model,
      error: t.error,
      orders: t.ordersAfter.map((o) => ({ id: o.order_id, total: o.total, lines: o.lines.map((l) => `${l.quantity}× ${l.name}`) })),
    })),
  };
}

async function main() {
  const base = arg("base", process.env.BASE_URL ?? "https://hackathon-phi-teal.vercel.app").replace(/\/$/, "");
  const modeArg = arg("mode", "both");
  const modes: Mode[] = modeArg === "both" ? ["genie", "foreign"] : [modeArg as Mode];
  const k = Number(arg("k", "1"));
  const concurrency = Number(arg("concurrency", "3"));
  const ids = arg("ids", "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter(Boolean);
  const plans = loadIntents()
    .filter((i) => !ids.length || ids.includes(i.id))
    .map(planFor);
  const outDir = path.join("evals", "results");
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

  const sections: string[] = [`# Twiggy evals: ${plans.length} intents, k=${k}, against ${base}`, ""];
  for (const mode of modes) {
    const jobs = plans.flatMap((plan) => Array.from({ length: k }, (_, i) => ({ plan, trial: i + 1 })));
    const results = await pool(jobs, concurrency, (j) => runOne(mode, base, j.plan, j.trial));
    const md = report(mode, results, k);
    sections.push(md, "");
    writeFileSync(path.join(outDir, `${mode}-${stamp}.json`), JSON.stringify({ mode, base, k, at: new Date().toISOString(), results: results.map(slim) }, null, 1));
  }
  const markdown = sections.join("\n");
  writeFileSync(path.join(outDir, `report-${stamp}.md`), markdown);
  console.log(`\n${markdown}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
