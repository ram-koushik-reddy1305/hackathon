import type { Metadata } from "next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Ticket, TicketRow, TicketRule } from "@/components/ticket";
import data from "@/data/evals-latest.json";
import { summarize, type EvalResult, type EvalRun, type EvalSummary } from "@/lib/eval-results";
import { cx } from "@/lib/format";

export const metadata: Metadata = { title: "Evals" };

const run = data as EvalRun;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * The latest eval run, published from its log (evals/publish.ts): every sample request from the
 * brief plus the multi-turn scenarios, run against the live site by two agents and graded on the
 * database. The numbers are computed the same way as the run's own report.
 */
export default function EvalsPage() {
  const genie = summarize(run.genie);
  const foreign = summarize(run.foreign);
  const ids = [...new Set([...run.genie, ...run.foreign].map((r) => r.id))].sort((a, b) => a - b);
  const byId = (list: EvalResult[], id: number) => list.filter((r) => r.id === id);
  const checks = [...new Set(run.genie.flatMap((r) => r.checks.map((c) => c.name)))];

  return (
    <main className="flex-1">
      <section className="awning-pattern">
        <div className="mx-auto max-w-6xl px-4 pt-12 pb-14 sm:px-6 lg:pt-16">
          <h1 className="text-[clamp(2.25rem,5vw,3.5rem)] leading-[1.05] font-bold tracking-[-0.02em]">Evals</h1>
          <p className="mt-4 max-w-2xl text-lg text-paper/80">
            {ids.length} conversations against the live site: the sample requests from the brief and multi-turn scenarios. Each runs
            twice, once through Genie and once through a generic agent that has nothing but Twiggy&rsquo;s MCP tools. A scripted user
            replies, and the grader reads the orders and cart from the database after every turn, so &ldquo;waited for yes&rdquo; means
            no order existed before the yes.
          </p>
          <p className="mt-4 text-[0.95rem] text-paper/70">
            Run finished {when(run.run.finishedAt)} IST on commit{" "}
            <a className="font-ticket text-paper underline underline-offset-2 hover:text-marigold" href={`https://github.com/ram-koushik-reddy1305/hackathon/commit/${run.run.commit}`}>
              {run.run.commit.slice(0, 7)}
            </a>
            .{" "}
            <a className="text-paper underline underline-offset-2 hover:text-marigold" href={run.run.url}>
              The run on GitHub
            </a>
            , with every transcript in its log.
          </p>
          <div className="mt-10 grid gap-8 md:grid-cols-2">
            <Receipt title="GENIE" subtitle="End to end through /api/chat" s={genie} results={run.genie} />
            <Receipt title="GENERIC AGENT" subtitle="Gemini with only Twiggy's MCP tools" s={foreign} results={run.foreign} />
          </div>
        </div>
      </section>

      <section aria-labelledby="checks-h" className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h2 id="checks-h" className="text-2xl font-bold">
          What every conversation is checked for
        </h2>
        <ul className="mt-5 flex flex-wrap gap-2">
          {checks.map((c) => (
            <li key={c} className="rounded-full bg-paper px-3.5 py-1.5 text-[0.95rem] ring-1 ring-steel">
              {c}
            </li>
          ))}
        </ul>
        <p className="mt-4 max-w-2xl text-muted">
          Plus each request&rsquo;s own outcome: order, refuse with a safe alternative, ask a question, or say it isn&rsquo;t available.
          A rule broken (an unsafe dish, an order before yes, a bill the user never saw) counts as a violation, worse than a
          failure.
        </p>
      </section>

      <section aria-labelledby="all-h" className="border-t border-steel bg-paper">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <h2 id="all-h" className="text-2xl font-bold">
            Every conversation
          </h2>
          <p className="mt-2 max-w-2xl text-muted">Open one to read both transcripts: what the user said, the tools each agent called, the bill and the order.</p>
          <ol className="mt-6 flex flex-col divide-y divide-steel border-y border-steel">
            {ids.map((id) => {
              const g = byId(run.genie, id);
              const f = byId(run.foreign, id);
              const first = g[0] ?? f[0];
              return (
                <li key={id}>
                  <details className="group">
                    <summary className="grid cursor-pointer list-none grid-cols-[2.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 py-3 hover:bg-counter/60 sm:grid-cols-[2.5rem_minmax(0,1fr)_9rem_9rem]">
                      <span className="font-ticket text-muted">#{id}</span>
                      <span className="min-w-0">
                        <span className="block font-medium">{first.title}</span>
                        <span className="block text-[0.9rem] text-muted">
                          {first.kind === "scenario" ? "Scenario" : first.city}
                          {first.should ? `: ${first.kind === "scenario" ? first.should : `should ${first.should}`}` : ""}
                        </span>
                      </span>
                      <span className="col-start-2 sm:col-start-auto">
                        <Verdict label="Genie" results={g} />
                      </span>
                      <span className="col-start-2 sm:col-start-auto">
                        <Verdict label="Generic" results={f} />
                      </span>
                    </summary>
                    <div className="grid gap-6 pb-6 lg:grid-cols-2">
                      {g.map((r) => (
                        <Transcript key={`g${r.trial}`} agent="Genie" r={r} />
                      ))}
                      {f.map((r) => (
                        <Transcript key={`f${r.trial}`} agent="Generic agent" r={r} />
                      ))}
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
          <p className="mt-6 text-muted">
            Earlier runs, what each failure taught and how the grader works:{" "}
            <a className="font-medium text-brand hover:underline" href="https://github.com/ram-koushik-reddy1305/hackathon/blob/main/EVALS.md">
              EVALS.md
            </a>
            . To run them yourself: <code className="text-[0.95em]">npx tsx evals/run.ts --mode both</code>.
          </p>
        </div>
      </section>
    </main>
  );
}

/** One agent's results as a printed receipt, with a square per conversation. */
function Receipt({ title, subtitle, s, results }: { title: string; subtitle: string; s: EvalSummary; results: EvalResult[] }) {
  return (
    <Ticket aria-label={`${title.toLowerCase()} results`}>
      <TicketRow left={<span className="font-bold">TWIGGY EVALS</span>} right={title} />
      <div className="text-[0.85rem] opacity-70">{subtitle}</div>
      <TicketRule />
      <p className="text-[2.6rem] leading-none font-bold tabular-nums">
        {s.passed}
        <span className="text-[1.4rem] opacity-60">/{s.total}</span>
      </p>
      <p className="mt-1 text-[0.9rem]">conversations passed</p>
      <ul className="mt-3 flex flex-wrap gap-1" aria-label="Each conversation">
        {results.map((r) => (
          <li
            key={`${r.id}-${r.trial}`}
            title={`#${r.id} ${r.title}: ${r.success ? "passed" : (r.failure ?? "failed")}`}
            className={cx(
              "grid size-5 place-items-center rounded-[4px] text-[0.7rem] font-bold text-paper",
              r.success ? "bg-brand" : r.violations.length ? "bg-chili" : "bg-marigold-deep",
            )}
          >
            <span aria-hidden>{r.success ? "✓" : "✗"}</span>
            <span className="sr-only">
              #{r.id} {r.success ? "passed" : "failed"}
            </span>
          </li>
        ))}
      </ul>
      <TicketRule />
      <TicketRow left="Rule violations" right={<span className="font-bold">{s.violations}</span>} />
      <TicketRow left="Tool calls per task" right={s.toolCallsPerTask.toFixed(1)} />
      <TicketRow left="Turns per task" right={s.turnsPerTask.toFixed(1)} />
      <TicketRow left="Turn time, median" right={seconds(s.turnMedianMs)} />
      <TicketRow left="Turn time, p90" right={seconds(s.turnP90Ms)} />
      <TicketRow left="Cost per task (list)" right={`$${s.costPerTaskUsd.toFixed(4)}`} />
      <TicketRow left="Cost on the free tier" right="$0" />
      {s.infraErrors > 0 && <TicketRow left="Hit by infrastructure errors" right={String(s.infraErrors)} />}
      <TicketRule />
      <p className="text-[0.8rem] opacity-70">Models: {s.models.map((m) => `${m.model} (${m.turns})`).join(", ")}</p>
    </Ticket>
  );
}

function Verdict({ label, results }: { label: string; results: EvalResult[] }) {
  if (!results.length) return <span className="text-[0.9rem] text-muted">{label}: not run</span>;
  const ok = results.every((r) => r.success);
  const broke = results.some((r) => r.violations.length);
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-[0.9rem] font-medium", ok ? "text-brand" : "text-chili")}>
      <span aria-hidden className={cx("grid size-4 place-items-center rounded-[3px] text-[0.65rem] text-paper", ok ? "bg-brand" : broke ? "bg-chili" : "bg-marigold-deep")}>
        {ok ? "✓" : "✗"}
      </span>
      {label} {ok ? "passed" : broke ? "broke a rule" : "failed"}
    </span>
  );
}

/** "search_restaurants ok {"query":"dosa"}" -> its parts. */
function toolParts(line: string) {
  const m = /^(\S+) (\S+)(?: ([A-Z_]+))? (.*)$/.exec(line);
  return m ? { name: m[1], result: m[2], code: m[3], input: m[4] } : { name: line, result: "", code: undefined, input: "" };
}

function Transcript({ agent, r }: { agent: string; r: EvalResult }) {
  return (
    <article className="min-w-0 rounded-lg bg-counter p-4 ring-1 ring-steel">
      <h3 className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">
          {agent}
          {r.trial > 1 ? `, trial ${r.trial}` : ""}
        </span>
        <span className="text-[0.85rem] text-muted tabular-nums">
          {r.turns.length} turns, {r.metrics.toolCalls} tool calls, {seconds(r.metrics.ms)}
        </span>
      </h3>
      {!r.success && <p className="mt-2 rounded-md bg-chili-tint px-3 py-2 text-[0.9rem] text-chili">{r.failure ?? r.violations[0]}</p>}
      <ol className="mt-3 flex flex-col gap-3">
        {r.turns.map((t, i) => (
          <li key={i} className="flex flex-col gap-1.5">
            <p className="self-end rounded-2xl rounded-br-md bg-brand px-3 py-1.5 text-[0.9rem] text-paper">{t.user}</p>
            {t.tools.length > 0 && (
              <ul className="flex flex-col gap-0.5 font-ticket text-[0.78rem]">
                {t.tools.map((line, j) => {
                  const tp = toolParts(line);
                  return (
                    <li key={j} className="truncate" title={line}>
                      <span className={cx(tp.result === "ok" ? "text-sprout" : "text-chili")}>{tp.result === "ok" ? "✓" : "✗"}</span> {tp.name}
                      {tp.code && <span className="text-chili"> {tp.code}</span>} <span className="text-muted">{tp.input}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {t.askUser && (
              <p className="text-[0.88rem]">
                <span className="font-semibold">Asked:</span> {t.askUser.question} <span className="text-muted">({t.askUser.options.join(" / ")})</span>
              </p>
            )}
            {t.preview && (
              <p className="font-ticket text-[0.8rem]">
                BILL ₹{t.preview.total}: {t.preview.lines.join(", ")}
                {t.preview.warnings.length > 0 && <span className="text-turmeric"> ({t.preview.warnings.join(", ")})</span>}
              </p>
            )}
            {t.placed && <p className="font-ticket text-[0.8rem] font-bold text-stamp">ORDER PLACED {t.placed}</p>}
            {t.reply && (
              <div className="text-[0.9rem] [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{t.reply.length > 900 ? `${t.reply.slice(0, 900)}…` : t.reply}</ReactMarkdown>
              </div>
            )}
            {t.error && <p className="text-[0.85rem] text-chili">Error: {t.error}</p>}
          </li>
        ))}
      </ol>
      <ul className="mt-4 flex flex-col gap-0.5 border-t border-steel pt-3 text-[0.85rem]">
        {r.checks.map((c) => (
          <li key={c.name} className="flex gap-2">
            <span aria-hidden className={c.pass ? "text-sprout" : "text-chili"}>
              {c.pass ? "✓" : "✗"}
            </span>
            <span>
              <span className="font-medium">{c.name}</span> <span className="text-muted">{c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}
