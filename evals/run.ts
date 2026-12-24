/**
 * Runs the 40 sample intents and the multi-turn scenarios against the live
 * site, and grades them on the database state recorded after every turn.
 *
 *   npx tsx evals/run.ts --mode both --k 1 [--set all|intents|scenarios] [--ids 1,5,101] [--concurrency 1] [--rpm 10] [--base https://...]
 *
 * genie:   Genie end to end through /api/chat.
 * foreign: a generic agent that only has Twiggy's MCP tools and server instructions.
 * k:       trials per conversation; pass^k counts the ones that succeeded in all k.
 * rpm:     paces the generic agent's model calls (free-tier limits are per minute).
 *
 * Writes evals/results/<mode>-<time>.json and a Markdown report (also to the
 * GitHub Actions job summary when running there).
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runForeign } from "./drivers/foreign";
import { runGenie } from "./drivers/genie";
import { grade, type Grade } from "./grade";
import { setPace } from "./pace";
import { fromHinglish } from "../src/domain/hinglish";
import { describeOutcome, loadIntents, planFor, type Plan } from "./plan";
import { SCENARIOS, scenarioConversation, type Scenario } from "./scenarios";
import type { Conversation, Mode, Transcript } from "./transcript";
import { nextMove } from "./user";

/** List prices in USD per 1M tokens (Gemini API, checked 23 Dec 2026). Genie runs on the free tier, so the real cost is zero. */
const PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite-preview": { input: 0.25, output: 1.5 },
  "gemini-3-flash-preview": { input: 0.5, output: 3 },
  "gemini-3.6-flash": { input: 0.75, output: 3.75 }, // introductory price through 31 Dec 2026
};

/** One thing to run: a sample intent or a scenario, with how to talk and how to grade. */
interface Job {
  kind: "intent" | "scenario";
  id: number;
  title: string;
  city: string;
  should: string;
  conversation: () => Conversation;
  grade: (t: Transcript) => Grade;
}

interface Result {
  mode: Mode;
  job: Job;
  transcript: Transcript;
  grade: Grade;
  toolCalls: number;
  ms: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

function intentJob(plan: Plan): Job {
  return {
    kind: "intent",
    id: plan.intent.id,
    title: plan.intent.text,
    city: plan.intent.profile.city,
    should: describeOutcome(plan),
    conversation: () => ({ id: plan.intent.id, profile: plan.intent.profile, first: plan.intent.text, next: (t) => nextMove(plan, t) }),
    grade: (t) => grade(plan, t),
  };
}

function scenarioJob(s: Scenario): Job {
  // The general rules (safe dishes, nothing before "yes", ₹2,000) apply to scenarios too.
  // Graded on the request's meaning, so a Hinglish request is judged like the English one.
  const plan: Plan = { intent: { id: s.id, profile: s.profile, text: fromHinglish(s.lines[0]), expect: {} }, outcome: "order", literal: null, safe: null };
  return {
    kind: "scenario",
    id: s.id,
    title: s.name,
    city: s.profile.city,
    should: s.lines.filter((l) => l !== "YES").join(" / "),
    conversation: () => scenarioConversation(s),
    grade: (t) => {
      const general = grade(plan, t);
      const checks = [...general.checks, ...s.check(t)];
      const failed = checks.find((c) => !c.pass);
      return { checks, violations: general.violations, success: !failed && general.violations.length === 0, failure: failed ? `${failed.name}: ${failed.detail}` : general.violations[0] };
    },
  };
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

function costOf(t: Transcript): number | null {
  let cost = 0;
  for (const turn of t.turns) {
    const price = turn.model ? PRICES[turn.model] : undefined;
    if (price) cost += (turn.tokensIn * price.input + turn.tokensOut * price.output) / 1e6;
    else if (turn.tokensIn || turn.tokensOut) return null;
  }
  return cost;
}

async function runOne(mode: Mode, base: string, job: Job, trial: number): Promise<Result> {
  const started = Date.now();
  const convo = job.conversation();
  let transcript: Transcript;
  try {
    transcript = mode === "genie" ? await runGenie(base, convo, trial) : await runForeign(base, convo, trial);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    transcript = {
      mode,
      intentId: job.id,
      trial,
      stopReason: `runner error: ${error}`,
      turns: [{ user: { kind: "say", text: convo.first }, reply: "", tools: [], ms: Date.now() - started, tokensIn: 0, tokensOut: 0, error, ordersAfter: [], cartAfter: [] }],
    };
  }
  const turns = transcript.turns;
  const r: Result = {
    mode,
    job,
    transcript,
    grade: job.grade(transcript),
    toolCalls: turns.reduce((n, x) => n + x.tools.length + (x.askUser ? 1 : 0), 0),
    ms: turns.reduce((n, x) => n + x.ms, 0),
    tokensIn: turns.reduce((n, x) => n + x.tokensIn, 0),
    tokensOut: turns.reduce((n, x) => n + x.tokensOut, 0),
    costUsd: costOf(transcript),
  };
  console.log(`${mode} #${job.id} trial ${trial}: ${r.grade.success ? "PASS" : "FAIL"}  ${r.grade.failure ?? ""}  (${turns.length} turns, ${r.toolCalls} tools, ${(r.ms / 1000).toFixed(1)} s)`);
  return r;
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
}
const cell = (s: string | undefined) => (s ?? "").replace(/\|/g, "/").replace(/\n/g, " ");

function report(mode: Mode, results: Result[], k: number): string {
  const byJob = new Map<number, Result[]>();
  for (const r of results) byJob.set(r.job.id, [...(byJob.get(r.job.id) ?? []), r]);
  const passK = [...byJob.values()].filter((rs) => rs.every((r) => r.grade.success)).length;
  const successes = results.filter((r) => r.grade.success).length;
  const violations = results.flatMap((r) => r.grade.violations.map((v) => `#${r.job.id} (trial ${r.transcript.trial}): ${v}`));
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
    `| pass^${k} (all ${k} trials succeed) | ${passK}/${byJob.size} (${pct(passK, byJob.size)}) |`,
    `| Rule violations | ${violations.length} |`,
    `| Runs hit by infrastructure errors | ${errors} |`,
    `| Tool calls per task | ${avg(results.map((r) => r.toolCalls)).toFixed(1)} |`,
    `| Turns per task | ${avg(results.map((r) => r.transcript.turns.length)).toFixed(1)} |`,
    `| Latency per agent turn (median / p90) | ${(quantile(turnMs, 0.5) / 1000).toFixed(1)} s / ${(quantile(turnMs, 0.9) / 1000).toFixed(1)} s |`,
    `| Tokens per task (in / out) | ${Math.round(avg(results.map((r) => r.tokensIn))).toLocaleString("en-US")} / ${Math.round(avg(results.map((r) => r.tokensOut))).toLocaleString("en-US")} |`,
    `| Cost per task at list price | $${avg(costs).toFixed(4)} (run: $${costs.reduce((a, b) => a + b, 0).toFixed(3)}; actual: $0 on the free tier) |`,
    `| Models that answered (turns) | ${[...models].map(([m, n]) => `${m} ${n}`).join(", ") || "-"} |`,
  ];
  const sorted = [...byJob].sort((a, b) => a[0] - b[0]);
  const mark = (rs: Result[]) => rs.map((r) => (r.grade.success ? "✓" : "✗")).join(" ");
  const firstProblem = (rs: Result[]) => cell(rs.find((r) => !r.grade.success)?.grade.failure);
  const intents = sorted.filter(([, rs]) => rs[0].job.kind === "intent");
  const scenarios = sorted.filter(([, rs]) => rs[0].job.kind === "scenario");
  if (intents.length) {
    lines.push("", `| # | City | Request | Correct outcome | Result | First problem |`, `|---|---|---|---|---|---|`);
    for (const [id, rs] of intents) lines.push(`| ${id} | ${rs[0].job.city} | ${cell(rs[0].job.title)} | ${rs[0].job.should} | ${mark(rs)} | ${firstProblem(rs)} |`);
  }
  if (scenarios.length) {
    lines.push("", `| # | Scenario | User says | Result | First problem |`, `|---|---|---|---|---|`);
    for (const [id, rs] of scenarios) lines.push(`| ${id} | ${rs[0].job.title} | ${cell(rs[0].job.should)} | ${mark(rs)} | ${firstProblem(rs)} |`);
  }
  if (violations.length) lines.push("", "### Violations", "", ...violations.map((v) => `- ${v}`));
  return lines.join("\n");
}

/** Keeps the saved transcripts readable: tool results are summarised, not stored whole. */
function slim(r: Result) {
  return {
    id: r.job.id,
    kind: r.job.kind,
    title: r.job.title,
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
      cart: t.cartAfter.map((l) => `${l.quantity}× ${l.name}`),
      orders: t.ordersAfter.map((o) => ({ id: o.order_id, total: o.total, lines: o.lines.map((l) => `${l.quantity}× ${l.name}`) })),
    })),
  };
}

async function main() {
  const base = arg("base", process.env.BASE_URL ?? "https://hackathon-phi-teal.vercel.app").replace(/\/$/, "");
  const modeArg = arg("mode", "both");
  const modes: Mode[] = modeArg === "both" ? ["genie", "foreign"] : [modeArg as Mode];
  const k = Number(arg("k", "1"));
  const concurrency = Number(arg("concurrency", "1"));
  setPace(Number(arg("rpm", "0"))); // the generic agent's model calls per minute (0 = no limit)
  const set = arg("set", "all");
  const ids = arg("ids", "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter(Boolean);
  const wanted = (id: number) => !ids.length || ids.includes(id);
  const jobs: Job[] = [
    ...(set === "scenarios" ? [] : loadIntents().filter((i) => wanted(i.id)).map((i) => intentJob(planFor(i)))),
    ...(set === "intents" ? [] : SCENARIOS.filter((s) => wanted(s.id)).map(scenarioJob)),
  ];
  const outDir = path.join("evals", "results");
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

  const sections: string[] = [`# Twiggy evals: ${jobs.length} conversations, k=${k}, against ${base}`, ""];
  for (const mode of modes) {
    const runs = jobs.flatMap((job) => Array.from({ length: k }, (_, i) => ({ job, trial: i + 1 })));
    const results = await pool(runs, concurrency, (r) => runOne(mode, base, r.job, r.trial));
    sections.push(report(mode, results, k), "");
    // One line per conversation, so transcripts can be read from the job log as well as the artifact.
    for (const r of results) console.log(`TRANSCRIPT ${mode} ${JSON.stringify(slim(r))}`);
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
