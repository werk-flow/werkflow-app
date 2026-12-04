import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { z } from '../../zod';

import { gitEnvironment } from './git-environment';

// The Boat budget (docs/technical/boat-verification.md#budget): the owner capped Boat at the plan's
// included $20 of machine time a billing period (2026-12-04), so nothing is paid from the wallet.
// The machine that holds werkflow-planning's `boat-starts` lease reads the spend from Boat with its
// own key and publishes it in that lease's state (ops/boat-starts.py). A run reads it from there,
// without a key, before it starts or reuses a machine (boat-api.ts, machine-reuse.ts). A spend it
// cannot read, or one older than FRESH_MS, counts as over the budget.

/** The lease's repository; the workstation's git credentials read it, as ops/lease.py does. */
const LEASE_REMOTE = 'https://github.com/werk-flow/werkflow-planning.git';
const LEASE_REF = 'refs/leases/boat-starts';
/** Two of the counter's writes, which come every 10 minutes (ops/boat-starts.py, WRITE_EVERY). */
const FRESH_MS = 20 * 60_000;
/** How long one process trusts its reading: a run reads it before reuse and again before a start. */
const REUSE_MS = 60_000;
/** A fetch that takes longer counts as a budget it cannot read. */
const FETCH_MS = 20_000;

const budgetSchema = z.object({
  spent: z.number().nonnegative(),
  cap: z.number().positive(),
  /** Below the cap, so runs already going stay inside it. */
  stop_at: z.number().nonnegative(),
  period_end: z.string().datetime({ offset: true }),
  read_at: z.string().datetime({ offset: true }),
  /** Why the last read failed; the spend beside it is then the last good one. */
  error: z.string().optional(),
});
const leaseSchema = z.object({ state: z.object({ budget: z.unknown() }) });
const failedReadSchema = z.object({ error: z.string() });

/** Whether Boat may start or reuse a machine now, and the line that says why. */
export type BudgetVerdict = { within: boolean; line: string };

/** Answers the budget's verdict now; a client asks it before every machine start (boat-api.ts). */
export type BoatBudget = () => BudgetVerdict;

/** A start or reuse the budget refuses; its message is the verdict's line. */
export class BoatBudgetRefusal extends Error {
  constructor(line: string) {
    super(line);
    this.name = 'BoatBudgetRefusal';
  }
}

function utc(stamp: string): string {
  const iso = new Date(stamp).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

const dollars = (amount: number) => `$${amount.toFixed(2)}`;

const UNREADABLE = 'a spend this run cannot read counts as over the budget';

/** The verdict on the `boat-starts` lease's JSON at `now`. */
export function budgetVerdict(lease: unknown, now: Date): BudgetVerdict {
  const state = leaseSchema.safeParse(lease);
  const published = state.success ? state.data.state.budget : undefined;
  const reading = budgetSchema.safeParse(published);
  if (!reading.success) {
    const failed = failedReadSchema.safeParse(published);
    const why = failed.success ? ` (${failed.data.error})` : '';
    return { within: false, line: `the Boat budget was never read${why}; ${UNREADABLE}.` };
  }
  const { spent, cap, stop_at: stopAt, period_end: periodEnd, read_at: readAt, error } = reading.data;
  const ageMs = now.getTime() - Date.parse(readAt);
  if (!(ageMs <= FRESH_MS))
    return {
      within: false,
      line: `the Boat budget was last read at ${utc(readAt)}, over ${FRESH_MS / 60_000} minutes ago${error ? ` (${error})` : ''}; ${UNREADABLE} of ${dollars(cap)}.`,
    };
  const spend = `${dollars(spent)} of the ${dollars(cap)} Boat budget is spent this billing period, which ends on ${utc(periodEnd)}`;
  if (spent >= Math.min(stopAt, cap))
    return {
      within: false,
      line: `${spend}. Boat starts no machine from ${dollars(stopAt)}, so runs already going stay inside the budget.`,
    };
  return { within: true, line: `${spend}.` };
}

/** The `boat-starts` lease's JSON, fetched into a fresh bare repository that is removed after. */
export function fetchBudgetLease(remote = LEASE_REMOTE): unknown {
  mkdirSync(join(homedir(), '.cache'), { recursive: true });
  const folder = mkdtempSync(join(homedir(), '.cache', 'werkflow-boat-budget-'));
  const git = (args: readonly string[]) =>
    execFileSync('git', args, {
      cwd: folder,
      env: { ...gitEnvironment(), GIT_TERMINAL_PROMPT: '0' },
      encoding: 'utf8',
      timeout: FETCH_MS,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  try {
    git(['init', '--bare', '--quiet']);
    git(['fetch', '--quiet', '--no-write-fetch-head', remote, `+${LEASE_REF}:${LEASE_REF}`]);
    const lease: unknown = JSON.parse(git(['show', `${LEASE_REF}:lease.json`]));
    return lease;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * A budget that reads the published lease at most once a minute: a run asks before it reuses a
 * machine and again before it starts one. A lease it cannot fetch is a budget it cannot read.
 * @internal `fetchLease` and `now` are a test's stand-ins; runs use `boatBudget`.
 */
export function readingBoatBudget(
  fetchLease: () => unknown = fetchBudgetLease,
  now: () => Date = () => new Date(),
): BoatBudget {
  let remembered: { at: number; verdict: BudgetVerdict } | undefined;
  return () => {
    const at = now();
    if (remembered && at.getTime() - remembered.at < REUSE_MS) return remembered.verdict;
    let verdict: BudgetVerdict;
    try {
      verdict = budgetVerdict(fetchLease(), at);
    } catch {
      // git's message names the remote and its own failure; neither belongs in a run's one line.
      verdict = {
        within: false,
        line: `the Boat budget could not be read from werkflow-planning's ${LEASE_REF}; ${UNREADABLE}.`,
      };
    }
    remembered = { at: at.getTime(), verdict };
    return verdict;
  };
}

/** The budget every run asks, in this process. */
export const boatBudget: BoatBudget = readingBoatBudget();
