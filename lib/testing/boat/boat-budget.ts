import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { z } from '../../zod';

import { gitEnvironment } from './git-environment';

// The Boat budget (docs/technical/boat-budget.md): the plan's included machine time, shared out by day,
// and never the wallet (owner decision 2026-12-23). The machine that holds werkflow-planning's
// `boat-starts` lease reads the spend from Boat with its own key and publishes it with the day's share
// in that lease's state (ops/boat-starts.py). A run reads them from there, without a key, before it
// starts or reuses a machine (boat-api.ts, machine-reuse.ts). A budget it cannot read, or one older
// than FRESH_MS, counts as over the budget.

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

/** Fallback for the owner's per-member cap in Boat. The budget lease publishes changes as machine_limit. */
export const DEFAULT_MACHINE_LIMIT = 20;

const budgetSchema = z.object({
  machine_limit: z.number().int().positive().catch(DEFAULT_MACHINE_LIMIT),
  /** Dollars of the plan's included machine time used this billing period, of `cap`. */
  spent: z.number().nonnegative(),
  cap: z.number().positive(),
  /** Dollars the plan has left, without the wallet. */
  left: z.number(),
  /** New starts and reuse stop at this much left, for the runs already going. */
  reserve: z.number().positive(),
  /** What Boat charged on the UTC day `day`. */
  today: z.object({ day: z.string().date(), dollars: z.number().nonnegative() }),
  /** The day's share of the plan; from there on Boat takes only `finished` and `production` runs. */
  allowance: z.number().nonnegative(),
  /** From this much in a day on Boat takes only `production` runs. */
  day_stop: z.number().nonnegative(),
  period_end: z.string().datetime({ offset: true }),
  read_at: z.string().datetime({ offset: true }),
  /** Why the last read failed; the spend beside it is then the last good one. */
  error: z.string().optional(),
});
const leaseSchema = z.object({ state: z.object({ budget: z.unknown() }) });
const failedReadSchema = z.object({ error: z.string() });

/** What a command says its run is for: a finished PR's `test:verify`, or anything else. */
export type OwnBoatUse = 'finished' | 'other';
/** What a run is for. As the day's share runs out, `other` runs stop first, `production` runs last. */
export type BoatUse = 'production' | OwnBoatUse;

/** `production` when WERKFLOW_BOAT_ALERT names the `ci-alert` issue the run is for, else `own`. */
export function boatUse(own: OwnBoatUse, env: Readonly<Record<string, string | undefined>>): BoatUse {
  return /^[1-9]\d*$/.test(env.WERKFLOW_BOAT_ALERT ?? '') ? 'production' : own;
}

/** Whether Boat may start or reuse a machine now, and the line that says why. */
export type BudgetVerdict = { within: boolean; line: string; machineLimit?: number };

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

const dollars = (amount: number) => `${amount < 0 ? '-' : ''}$${Math.abs(amount).toFixed(2)}`;

const UNREADABLE = 'a spend this run cannot read counts as over the budget';

/** Why the day's charges keep a run for `use` off Boat, or undefined. An earlier day's charges no longer count. */
function dayRefusal(
  { today, allowance, day_stop: stop }: z.infer<typeof budgetSchema>,
  now: Date,
  use: BoatUse,
): string | undefined {
  const charged = today.day < now.toISOString().slice(0, 10) ? 0 : today.dollars;
  if (use === 'production') return undefined;
  if (charged >= stop)
    return `Boat charged ${dollars(charged)} today, and the day's stop is ${dollars(stop)}. Until 00:00 UTC it takes only runs for a production problem. A finished PR with a green Check goes to the merge queue without its Boat run, and says so.`;
  if (use === 'finished' || charged < allowance) return undefined;
  return `Boat charged ${dollars(charged)} today, and the day's share is ${dollars(allowance)}. Until 00:00 UTC it takes only the full test:verify of a finished PR and runs for a production problem. Run this on a workstation with room, or after 00:00 UTC.`;
}

/** The verdict on the `boat-starts` lease's JSON at `now` for a run that is for `use`. */
export function budgetVerdict(lease: unknown, now: Date, use: BoatUse): BudgetVerdict {
  const state = leaseSchema.safeParse(lease);
  const published = state.success ? state.data.state.budget : undefined;
  const reading = budgetSchema.safeParse(published);
  if (!reading.success) {
    const failed = failedReadSchema.safeParse(published);
    const why = failed.success ? ` (${failed.data.error})` : '';
    return { within: false, line: `the Boat budget was never read${why}; ${UNREADABLE}.` };
  }
  const { spent, cap, left, reserve, period_end: periodEnd, read_at: readAt, error } = reading.data;
  const used = `${dollars(spent)} of the plan's ${dollars(cap)} of Boat time`;
  const ageMs = now.getTime() - Date.parse(readAt);
  if (!(ageMs <= FRESH_MS && ageMs >= -SKEW_MS))
    return {
      within: false,
      line: `the Boat budget was last read at ${utc(readAt)}, not within the last ${FRESH_MS / 60_000} minutes, when ${used} was used and ${dollars(left)} was left in the billing period that ends on ${utc(periodEnd)}${error ? ` (${error})` : ''}; ${UNREADABLE}.`,
    };
  if (now.getTime() >= Date.parse(periodEnd))
    return {
      within: false,
      line: `${used} was used in the billing period that ended on ${utc(periodEnd)}, and the next one's spend is not read yet; ${UNREADABLE}.`,
    };
  const spend = `${used} is used this billing period, which ends on ${utc(periodEnd)}, and ${dollars(left)} is left`;
  if (left <= reserve)
    return {
      within: false,
      line: `${spend}. Boat starts and reuses no machine at ${dollars(reserve)} or less left, until the period ends. The wallet stays untouched: whether it may pay is the owner's decision.`,
    };
  const refused = dayRefusal(reading.data, now, use);
  if (refused) return { within: false, line: `${spend}. ${refused}` };
  return { within: true, line: `${spend}.`, machineLimit: reading.data.machine_limit };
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
 * A budget for `use` that fetches the published lease at most once a minute (a run asks before it reuses a
 * machine and again before it starts one) and judges it at the time of each ask. A lease it cannot
 * fetch is a budget it cannot read.
 * @internal `fetchLease` and `now` are a test's stand-ins; runs use `boatBudget`.
 */
export function readingBoatBudget(
  use: BoatUse,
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
    return fetched.lease ? budgetVerdict(fetched.lease.read, now(), use) : UNFETCHED;
  };
}

/** The budget a run asks that is for `own`, unless the environment names an alert. */
export function boatBudget(own: OwnBoatUse): BoatBudget {
  return readingBoatBudget(boatUse(own, process.env));
}
