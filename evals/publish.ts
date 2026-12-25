/**
 * Publishes an eval run for the /evals page: reads the TRANSCRIPT lines from a GitHub Actions job
 * log (one per conversation, written by evals/run.ts) and writes src/data/evals-latest.json.
 *
 *   npx tsx evals/publish.ts <job.log> --run <actions run id> --commit <sha>
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { EvalResult, EvalRun } from "../src/lib/eval-results";

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`--${name} is required`);
  return process.argv[i + 1];
}

const log = readFileSync(process.argv[2], "utf8").split("\n");
const runId = arg("run");
const out: EvalRun = {
  run: {
    id: runId,
    url: `https://github.com/ram-koushik-reddy1305/hackathon/actions/runs/${runId}`,
    commit: arg("commit"),
    finishedAt: `${log.filter((l) => /^\d{4}-\d\d-\d\dT/.test(l)).at(-1)?.slice(0, 19) ?? new Date().toISOString().slice(0, 19)}Z`,
    base: "https://hackathon-phi-teal.vercel.app",
  },
  genie: [],
  foreign: [],
};
for (const line of log) {
  const m = /TRANSCRIPT (genie|foreign) (\{.*\})\s*$/.exec(line);
  if (m) out[m[1] as "genie" | "foreign"].push(JSON.parse(m[2]) as EvalResult);
}
for (const list of [out.genie, out.foreign]) list.sort((a, b) => a.id - b.id || a.trial - b.trial);
writeFileSync("src/data/evals-latest.json", `${JSON.stringify(out)}\n`);
console.log(`genie ${out.genie.length}, foreign ${out.foreign.length} conversations -> src/data/evals-latest.json`);
