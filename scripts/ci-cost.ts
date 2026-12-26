import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type BoatRun, readBoatRuns } from '../lib/testing/boat/boat-runs';
import { formatCost, summarizeCost } from '../lib/testing/ci-cost/summary';
import { readResults } from '../lib/testing/ci/results';

// What CI cost per merged pull request (lib/testing/ci-cost/summary.ts): job-minutes, machine starts, setup
// share, reuse rate and ready-to-merge time, and the Boat verification runs beside them.
// Usage: bun scripts/ci-cost.ts [--json] [--boat <boat-runs.jsonl>]... <results folder>...
// A folder holds the `ci-result-*` artifacts of CI runs, one folder per run: `gh run download <run id>
// -p 'ci-result-*' -D <results folder>/<run id>`. GitHub keeps them for 30 days. --boat names a checkout's
// .agent-logs/boat-runs.jsonl (lib/testing/boat/boat-runs.ts); pass every checkout's, since a kept
// machine can serve another checkout. An unreadable input fails.

function boatRunsOf(path: string): BoatRun[] {
  // A path given by name must exist: a mistyped one would report no Boat runs at all.
  if (!existsSync(path)) throw new Error(`${path} does not exist.`);
  const runs = readBoatRuns(path);
  if ('unreadable' in runs) throw new Error(runs.unreadable);
  return runs;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { json: { type: 'boolean', default: false }, boat: { type: 'string', multiple: true } },
});
if (!positionals.length)
  throw new Error('Usage: bun scripts/ci-cost.ts [--json] [--boat <boat-runs.jsonl>]... <results folder>...');
const summary = summarizeCost(positionals.flatMap(readResults), values.boat?.flatMap(boatRunsOf));
console.info(values.json ? JSON.stringify(summary, null, 2) : formatCost(summary));
