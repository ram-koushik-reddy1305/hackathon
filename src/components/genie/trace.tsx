"use client";

import { useId, useState } from "react";
import { costUsd } from "@/agent/prices";
import type { TraceRun, TraceStep, TraceTool } from "@/agent/trace";
import { cx } from "@/lib/format";
import { TOOL_TITLES } from "./parts";

/**
 * Under each Genie reply: how the turn went. A one-line summary (time, steps, tool calls, tokens,
 * list-price cost) that opens into a waterfall of the steps and tool calls, like a network panel.
 * Every number is also written out beside its bar, so the bars are a picture of the text, not
 * the only place the numbers live.
 */

type Meta = { trace?: Record<string, TraceRun> } | undefined;

export function runsOf(metadata: unknown): TraceRun[] {
  const trace = (metadata as Meta)?.trace;
  return trace ? Object.values(trace).sort((a, b) => a.startedAt.localeCompare(b.startedAt)) : [];
}

const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`);
const thousands = (n: number) => n.toLocaleString("en-IN");

function costOf(steps: TraceStep[]): number | null {
  let total = 0;
  for (const s of steps) {
    const c = costUsd(s.model, s.tokensIn, s.tokensOut);
    if (c == null) return null;
    total += c;
  }
  return total;
}

function money(usd: number | null): string {
  if (usd == null) return "price unknown";
  if (usd === 0) return "$0";
  return usd < 0.001 ? `$${usd.toFixed(5)}` : `$${usd.toFixed(4)}`;
}

const STATUS_WORD: Record<TraceTool["status"], string> = { ok: "done", refused: "refused", failed: "failed", waiting: "waits for you" };

export function TraceLine({ metadata, live }: { metadata: unknown; live: boolean }) {
  const runs = runsOf(metadata);
  const [open, setOpen] = useState(false);
  const panel = useId();
  if (runs.length === 0) return null;

  const steps = runs.flatMap((r) => r.steps);
  const tools = steps.flatMap((s) => s.tools);
  const ms = runs.reduce((sum, r) => sum + r.ms, 0);
  const tokens = steps.reduce((sum, s) => sum + s.tokensIn + s.tokensOut, 0);
  const refused = tools.filter((t) => t.status === "refused").length;

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panel}
        className="group inline-flex flex-wrap items-center gap-x-2 rounded-md px-2 py-1 text-[0.8rem] text-muted tabular-nums hover:bg-paper hover:text-ink"
      >
        <span aria-hidden className={cx("size-1.5 rounded-full", live ? "animate-pulse bg-marigold" : "bg-sprout")} />
        <span>{live ? "Working" : seconds(ms)}</span>
        <span aria-hidden>·</span>
        <span>
          {steps.length} {steps.length === 1 ? "step" : "steps"}, {tools.length} {tools.length === 1 ? "tool call" : "tool calls"}
          {refused ? `, ${refused} refused` : ""}
        </span>
        <span aria-hidden>·</span>
        <span>{thousands(tokens)} tokens</span>
        <span aria-hidden>·</span>
        <span>{money(costOf(steps))}</span>
        <span className="font-semibold text-brand group-hover:underline">{open ? "Hide trace" : "Trace"}</span>
      </button>
      {open && (
        <div id={panel} className="mt-1 rounded-lg border border-steel bg-paper p-3 sm:p-4">
          {runs.map((run, i) => (
            <Waterfall key={run.startedAt} run={run} label={runs.length > 1 ? (i === 0 ? "Before your answer" : "After your answer") : null} />
          ))}
          <TraceTotals steps={steps} />
        </div>
      )}
    </div>
  );
}

/** One request: a row per step (the model thinking) and per tool call, on a shared time axis. */
function Waterfall({ run, label }: { run: TraceRun; label: string | null }) {
  const total = Math.max(run.ms, 1);
  const pos = (at: number, ms: number) => ({
    left: `${Math.min(100, (at / total) * 100)}%`,
    width: `max(3px, ${Math.min(100 - (at / total) * 100, (ms / total) * 100)}%)`,
  });

  return (
    <section className="mb-3 last:mb-0" aria-label={label ?? "Steps of this reply"}>
      {label && <h4 className="mb-1.5 text-[0.8rem] font-semibold text-muted">{label}</h4>}
      <ol className="flex flex-col gap-1.5">
        {run.steps.map((s, i) => (
          <li key={i}>
            <Row
              name={
                <>
                  <span className="font-semibold">Step {i + 1}</span> <span className="text-muted">{s.model ?? "model"}</span>
                </>
              }
              bar={
                <span
                  className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-brand/25"
                  style={pos(s.at, s.ms)}
                  title={`Model ${seconds(s.modelMs)}${s.firstOutputMs != null ? `, first output after ${seconds(s.firstOutputMs)}` : ""}; ${thousands(s.tokensIn)} tokens in, ${thousands(s.tokensOut)} out`}
                >
                  <span className="absolute inset-y-0 left-0 rounded-full bg-brand/70" style={{ width: `${Math.min(100, (s.modelMs / Math.max(s.ms, 1)) * 100)}%` }} />
                </span>
              }
              value={seconds(s.ms)}
            />
            {s.tools.length > 0 && (
              <ol className="mt-1 flex flex-col gap-1">
                {s.tools.map((t, j) => (
                  <li key={j}>
                    <Row
                      indent
                      name={
                        <>
                          <span>{TOOL_TITLES[t.name] ?? t.name}</span>{" "}
                          <span className={cx(t.status === "refused" || t.status === "failed" ? "text-chili" : "text-muted")}>
                            {t.code ? t.code : STATUS_WORD[t.status]}
                          </span>
                        </>
                      }
                      bar={
                        <span
                          className={cx(
                            "absolute top-1/2 h-2 -translate-y-1/2 rounded-full",
                            t.status === "ok" && "bg-sprout",
                            (t.status === "refused" || t.status === "failed") && "bg-chili",
                            t.status === "waiting" && "bg-steel",
                          )}
                          style={pos(t.at, t.ms ?? 0)}
                          title={`${t.name}: ${t.code ?? STATUS_WORD[t.status]}${t.ms != null ? `, ${seconds(t.ms)}` : ""}`}
                        />
                      }
                      value={t.ms != null ? seconds(t.ms) : "—"}
                    />
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Row({ name, bar, value, indent = false }: { name: React.ReactNode; bar: React.ReactNode; value: string; indent?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,13rem)_minmax(4rem,1fr)_3.5rem] items-center gap-3 text-[0.8rem] leading-5">
      <span className={cx("truncate", indent && "pl-4")}>{name}</span>
      <span className="relative h-4 border-l border-steel" aria-hidden>
        {bar}
      </span>
      <span className="text-right tabular-nums text-muted">{value}</span>
    </div>
  );
}

function TraceTotals({ steps }: { steps: TraceStep[] }) {
  const tokensIn = steps.reduce((sum, s) => sum + s.tokensIn, 0);
  const tokensOut = steps.reduce((sum, s) => sum + s.tokensOut, 0);
  const models = [...new Set(steps.map((s) => s.model).filter(Boolean))].join(", ");
  return (
    <p className="mt-3 border-t border-steel pt-2 text-[0.8rem] text-muted">
      {thousands(tokensIn)} tokens in, {thousands(tokensOut)} out, on {models || "the model chain"}. At list price {money(costOf(steps))}; on the free tier it
      costs nothing. Darker part of a step: waiting for the model.
    </p>
  );
}
