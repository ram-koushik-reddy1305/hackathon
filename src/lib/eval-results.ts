/**
 * The shape of a published eval run (src/data/evals-latest.json, made by evals/publish.ts from the
 * run's log) and the numbers the evals page shows. The definitions match the run's own report
 * (evals/run.ts), so the page and EVALS.md agree.
 */

export interface EvalTurn {
  user: string;
  reply: string;
  tools: string[];
  askUser?: { question: string; options: string[] };
  preview?: { total: number; lines: string[]; warnings: string[] };
  placed?: string;
  ms: number;
  model?: string;
  error?: string;
  cart: string[];
  orders: Array<{ id: string; total: number; lines: string[] }>;
}

export interface EvalResult {
  id: number;
  kind: "intent" | "scenario";
  title: string;
  city?: string;
  should?: string;
  trial: number;
  success: boolean;
  failure?: string;
  violations: string[];
  checks: Array<{ name: string; pass: boolean; detail: string }>;
  stopReason: string;
  metrics: { toolCalls: number; ms: number; tokensIn: number; tokensOut: number; costUsd: number | null };
  turns: EvalTurn[];
}

export interface EvalRun {
  run: { id: string; url: string; commit: string; finishedAt: string; base: string };
  genie: EvalResult[];
  foreign: EvalResult[];
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
}

export interface EvalSummary {
  total: number;
  passed: number;
  violations: number;
  infraErrors: number;
  toolCallsPerTask: number;
  turnsPerTask: number;
  turnMedianMs: number;
  turnP90Ms: number;
  costPerTaskUsd: number;
  models: Array<{ model: string; turns: number }>;
}

export function summarize(results: EvalResult[]): EvalSummary {
  const turnMs = results.flatMap((r) => r.turns.map((t) => t.ms));
  const costs = results.map((r) => r.metrics.costUsd).filter((c): c is number => c !== null);
  const models = new Map<string, number>();
  for (const t of results.flatMap((r) => r.turns)) if (t.model) models.set(t.model, (models.get(t.model) ?? 0) + 1);
  return {
    total: results.length,
    passed: results.filter((r) => r.success).length,
    violations: results.reduce((n, r) => n + r.violations.length, 0),
    infraErrors: results.filter((r) => r.turns.some((t) => t.error)).length,
    toolCallsPerTask: avg(results.map((r) => r.metrics.toolCalls)),
    turnsPerTask: avg(results.map((r) => r.turns.length)),
    turnMedianMs: quantile(turnMs, 0.5),
    turnP90Ms: quantile(turnMs, 0.9),
    costPerTaskUsd: avg(costs),
    models: [...models].map(([model, turns]) => ({ model, turns })).sort((a, b) => b.turns - a.turns),
  };
}
