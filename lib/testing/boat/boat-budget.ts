import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { z } from '../../zod';

import { gitEnvironment } from './git-environment';

// The Boat budget (docs/technical/boat-budget.md): the owner capped Boat at the plan's
// included $20 of machine time a billing period (2026-12-04), so nothing is paid from the wallet.
// The machine that holds werkflow-planning's `boat-starts` lease reads the spend from Boat with its
// own key and publishes it in that lease's state (ops/boat-starts.py). A run reads it from there,
// without a key, before it starts or reuses a machine (boat-api.ts, machine-reuse.ts). A spend it
// cannot read, or one older than FRESH_MS, counts as over the budget. At `kill_at` the lease's holder
// deletes every live machine, runs already going and branches without this gate included, so the
// cap holds; a run whose machine went says so (`killed`).

/** The lease's repository; the workstation's git credentials read it, as ops/lease.py does. */
const LEASE_REMOTE = 'https://github.com/werk-flow/werkflow-planning.git';
const LEASE_REF = 'refs/leases/boat-starts';
/** Two of the counter's writes, which come every 10 minutes (ops/boat-starts.py, WRITE_EVERY). */
const FRESH_MS = 20 * 60_000;
/** How long one process keeps a fetched lease: a run reads it before reuse and again before a start. */
const REUSE_MS = 60_000;
/** How far a reading may lie ahead of this machine's clock. */
const SKEW_MS = 2 * 60_000;
/** A fetch that takes longer counts as a budget it cannot read. */
const FETCH_MS = 20_000;

const budgetSchema = z.object({
  spent: z.number().nonnegative(),
  cap: z.number().positive(),
  /** Below the cap, so runs already going stay inside it. */
  stop_at: z.number().nonnegative(),
  /** Where the holder deletes every live machine; absent in a lease the counter wrote before it. */
  kill_at: z.number().nonnegative().optional(),
  period_end: z.string().datetime({ offset: true }),
  read_at: z.string().datetime({ offset: true }),
  /** Why the last read failed; the spend beside it is then the last good one. */
  error: z.string().optional(),
});
const leaseSchema = z.object({ state: z.object({ budget: z.unknown() }) });
const failedReadSchema = z.object({ error: z.string() });

/**
 * Whether Boat may start or reuse a machine now, and the line that says why; `killed` when the
 * counter deletes every live machine at this spend.
 */
export type BudgetVerdict = { within: boolean; line: string; killed?: true };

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
  const {
    spent,
    cap,
    stop_at: stopAt,
    kill_at: killAt,
    period_end: periodEnd,
    read_at: readAt,
    error,
  } = reading.data;
  const ageMs = now.getTime() - Date.parse(readAt);
  if (!(ageMs <= FRESH_MS && ageMs >= -SKEW_MS))
    return {
      within: false,
      line: `the Boat budget was last read at ${utc(readAt)}, not within the last ${FRESH_MS / 60_000} minutes, when ${dollars(spent)} of ${dollars(cap)} was spent${error ? ` (${error})` : ''}; ${UNREADABLE}.`,
    };
  if (now.getTime() >= Date.parse(periodEnd))
    return {
      within: false,
      line: `the Boat billing period the budget names ended on ${utc(periodEnd)}, and the next one's spend is not read yet; ${UNREADABLE}.`,
    };
  const spend = `${dollars(spent)} of the ${dollars(cap)} Boat budget is spent this billing period, which ends on ${utc(periodEnd)}`;
  if (killAt !== undefined && spent >= killAt)
    return {
      within: false,
      line: `${spend}. From ${dollars(killAt)} the budget counter deletes every live Boat machine, this run's included.`,
      killed: true,
    };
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

const UNFETCHED: BudgetVerdict = {
  within: false,
  line: `the Boat budget could not be read from werkflow-planning's ${LEASE_REF}; ${UNREADABLE}.`,
};

/**
 * A budget that fetches the published lease at most once a minute (a run asks before it reuses a
 * machine and again before it starts one) and judges it at the time of each ask. A lease it cannot
 * fetch is a budget it cannot read.
 * @internal `fetchLease` and `now` are a test's stand-ins; runs use `boatBudget`.
 */
export function readingBoatBudget(
  fetchLease: () => unknown = fetchBudgetLease,
  now: () => Date = () => new Date(),
): BoatBudget {
  let fetched: { at: number; lease: { read: unknown } | null } | undefined;
  return () => {
    if (!fetched || now().getTime() - fetched.at >= REUSE_MS) {
      let lease: { read: unknown } | null;
      try {
        lease = { read: fetchLease() };
      } catch {
        // git's message names the remote and its own failure; neither belongs in a run's one line.
        lease = null;
      }
      fetched = { at: now().getTime(), lease };
    }
    return fetched.lease ? budgetVerdict(fetched.lease.read, now()) : UNFETCHED;
  };
}

/** The budget every run asks, in this process. */
export const boatBudget: BoatBudget = readingBoatBudget();

/**
 * The budget's line when the counter deleted every machine at its kill line, for a run whose machine
 * went; undefined for any other end, and once the run is interrupted.
 */
export function killedLine(signal: AbortSignal, budget: BoatBudget = boatBudget): string | undefined {
  if (signal.aborted) return undefined;
  const verdict = budget();
  return verdict.killed ? verdict.line : undefined;
}
