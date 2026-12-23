// Rule test: a run starts or reuses a Boat machine only while the published budget is fresh, more
// than its reserve is left of the plan and the day's share still takes a run of its kind; a budget it
// cannot read counts as over the budget (owner decision 2026-12-23: the wallet stays untouched).
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';

import {
  type BoatUse,
  boatUse,
  budgetVerdict as verdictFor,
  fetchBudgetLease,
  readingBoatBudget,
} from './boat-budget';
import { gitEnvironment } from './git-environment';
import { temporaryDirectory } from '../temporary-directory';

const NOW = new Date('2026-12-05T10:00:00Z');
const budgetVerdict = (published: unknown, now: Date) => verdictFor(published, now, 'finished');

/** The `boat-starts` lease as ops/boat-starts.py publishes it, with `budget` in its state. */
function lease(budget: Record<string, unknown> | null) {
  return { holder: 'vm', until: '2026-12-05T10:20:00Z', state: { days: {}, budget } };
}

/** The budget after `spent` of the plan's $20 with `wallet` dollars in the wallet, as the counter publishes it. */
const reading = (spent: number, readAt = '2026-12-05T09:50:00Z', wallet = 0) => ({
  spent,
  cap: 20,
  wallet,
  left: Math.round(Math.max(20 - spent, 0) * 100) / 100,
  reserve: 1,
  period_end: '2026-12-17T00:00:00Z',
  read_at: readAt,
  start_limit: 200,
  saved_snapshots: true,
  today: { day: '2026-12-05', dollars: 0, wallet: 0 },
  allowance: 1.5,
  day_stop: 3,
});

test('more than the reserve left starts a machine, and the line names the spend, the money left and the period end', () => {
  expect(budgetVerdict(lease(reading(18.99)), NOW)).toEqual({
    within: true,
    machineLimit: 20,
    line: "$18.99 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and $1.01 is left.",
  });
});

test('at the reserve or less left of the plan Boat starts nothing, whatever the wallet holds and the run is for', () => {
  const line =
    "$19.00 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and $1.00 is left. Boat starts and reuses no machine at $1.00 or less left, until the period ends. The wallet stays untouched: whether it may pay is the owner's decision.";
  expect(budgetVerdict(lease(reading(19)), NOW)).toEqual({ within: false, line });
  for (const use of ['production', 'finished', 'other'] as const)
    expect(verdictFor(lease(reading(20, undefined, 50)), NOW, use).within).toBe(false);
});

test("from the day's share on Boat takes only finished PRs and production problems, from the stop on only the latter", () => {
  const takes = (charged: number, day = '2026-12-05') =>
    (['other', 'finished', 'production'] as const).filter(
      (use) => verdictFor(lease({ ...reading(5), today: { day, dollars: charged } }), NOW, use).within,
    );
  expect(takes(1.49)).toEqual(['other', 'finished', 'production']);
  expect(takes(1.5)).toEqual(['finished', 'production']);
  expect(takes(2.99)).toEqual(['finished', 'production']);
  expect(takes(3)).toEqual(['production']);
  // The counter writes only every 10 minutes, so after midnight its reading may still hold yesterday.
  expect(takes(9, '2026-12-04')).toEqual(['other', 'finished', 'production']);
  // Only an earlier day starts at $0: a counter's clock ahead of this one still counts, and no date is unreadable.
  expect(takes(9, '2026-12-06')).toEqual(['production']);
  expect(takes(9, '')).toEqual([]);
});

test('a refusal for the day says what Boat still takes and where the run goes instead', () => {
  const refusal = (use: BoatUse, charged: number) =>
    verdictFor(lease({ ...reading(5), today: { day: '2026-12-05', dollars: charged } }), NOW, use).line;
  expect(refusal('other', 1.6)).toBe(
    "$5.00 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and $15.00 is left. Boat charged $1.60 today, and the day's share is $1.50. Until 00:00 UTC it takes only the full test:verify of a finished PR and runs for a production problem. Run this on a workstation with room, or after 00:00 UTC.",
  );
  expect(refusal('finished', 3.2)).toBe(
    "$5.00 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and $15.00 is left. Boat charged $3.20 today, and the day's stop is $3.00. Until 00:00 UTC it takes only runs for a production problem. A finished PR with a green Check goes to the merge queue without its Boat run, and says so.",
  );
});

test('only the number of an alert makes a run one for a production problem', () => {
  expect(boatUse('other', { WERKFLOW_BOAT_ALERT: '1217' })).toBe('production');
  for (const value of [undefined, '', '0', 'yes', '#1217'])
    expect(boatUse('finished', { WERKFLOW_BOAT_ALERT: value })).toBe('finished');
});

test('a spend read over 20 minutes ago counts as over the budget, with the last spend and read failure', () => {
  expect(budgetVerdict(lease(reading(1, '2026-12-05T09:40:00Z')), NOW).within).toBe(true);
  expect(
    budgetVerdict(
      lease({ ...reading(1, '2026-12-05T09:39:59Z'), error: 'Boat answered 403 to the limits read' }),
      NOW,
    ),
  ).toEqual({
    within: false,
    line: "the Boat budget was last read at 2026-12-05 09:39 UTC, not within the last 20 minutes, when $1.00 of the plan's $20.00 of Boat time was used and $19.00 was left in the billing period that ends on 2026-12-17 00:00 UTC (Boat answered 403 to the limits read); a spend this run cannot read counts as over the budget.",
  });
});

test('a reading from beyond the clock or from an ended billing period counts as over the budget', () => {
  expect(budgetVerdict(lease(reading(1, '2026-12-05T10:02:00Z')), NOW).within).toBe(true);
  expect(budgetVerdict(lease(reading(1, '2026-12-05T10:02:01Z')), NOW).within).toBe(false);
  const ended = { ...reading(1), period_end: '2026-12-05T10:00:00Z' };
  expect(budgetVerdict(lease(ended), NOW)).toEqual({
    within: false,
    line: "$1.00 of the plan's $20.00 of Boat time was used in the billing period that ended on 2026-12-05 10:00 UTC, and the next one's spend is not read yet; a spend this run cannot read counts as over the budget.",
  });
  expect(budgetVerdict(lease(ended), new Date(NOW.getTime() - 1)).within).toBe(true);
});

test('a budget never read, or a lease without one, counts as over the budget', () => {
  expect(budgetVerdict(lease({ error: 'Boat answered 403 to the limits read' }), NOW)).toEqual({
    within: false,
    line: 'the Boat budget was never read (Boat answered 403 to the limits read); a spend this run cannot read counts as over the budget.',
  });
  for (const published of [
    lease(null),
    { holder: 'vm' },
    'not a lease',
    lease({ ...reading(1), spent: '1' }),
    // A reserve of nothing would stop only once the money is gone.
    lease({ ...reading(1), reserve: 0 }),
    // The counter's shape before it shared the plan out by day.
    lease({ ...reading(1), allowance: undefined, day_stop: undefined }),
  ])
    expect(budgetVerdict(published, NOW)).toEqual({
      within: false,
      line: 'the Boat budget was never read; a spend this run cannot read counts as over the budget.',
    });
});

/** A bare repository that holds `json` as lease.json at refs/leases/boat-starts, as ops/lease.py writes it. */
function leaseRemote(json: string): string {
  const remote = temporaryDirectory('boat-budget-remote-');
  const git = (args: string[], input?: string) =>
    execFileSync('git', args, { cwd: remote, env: gitEnvironment(), encoding: 'utf8', input }).trim();
  git(['init', '--bare', '-q']);
  const blob = git(['hash-object', '-w', '--stdin'], json);
  const tree = git(['mktree'], `100644 blob ${blob}\tlease.json\n`);
  const commit = git([
    '-c',
    'user.name=lease',
    '-c',
    'user.email=lease@werk-flow.invalid',
    'commit-tree',
    tree,
    '-m',
    'lease',
  ]);
  git(['update-ref', 'refs/leases/boat-starts', commit]);
  return remote;
}

test('the lease is fetched from its ref without a clone or a key', () => {
  const published = lease(reading(4.2));
  expect(fetchBudgetLease(leaseRemote(JSON.stringify(published)))).toEqual(published);
  expect(() => fetchBudgetLease(temporaryDirectory('boat-budget-empty-'))).toThrow();
});

test('a lease it cannot fetch is a budget it cannot read, and one process reads it once a minute', () => {
  let now = NOW;
  let fetches = 0;
  let answer: () => unknown = () => {
    throw new Error('fatal: could not read Username for https://github.com');
  };
  const budget = readingBoatBudget(
    'finished',
    () => {
      fetches += 1;
      return answer();
    },
    () => now,
  );
  expect(budget()).toEqual({
    within: false,
    line: "the Boat budget could not be read from werkflow-planning's refs/leases/boat-starts; a spend this run cannot read counts as over the budget.",
  });
  answer = () => lease(reading(2));
  now = new Date(NOW.getTime() + 59_999);
  expect(budget().within).toBe(false);
  expect(fetches).toBe(1);
  now = new Date(NOW.getTime() + 60_000);
  expect(budget().within).toBe(true);
  expect(fetches).toBe(2);
});

test('a fetched lease is judged at each ask, so a reading turns stale inside the minute it is kept', () => {
  let now = NOW;
  let fetches = 0;
  const budget = readingBoatBudget(
    'finished',
    () => {
      fetches += 1;
      return lease(reading(2, '2026-12-05T09:40:30Z'));
    },
    () => now,
  );
  expect(budget().within).toBe(true);
  now = new Date(NOW.getTime() + 31_000);
  expect(budget().within).toBe(false);
  expect(fetches).toBe(1);
});

test('a repository the remote reads as JSON it cannot parse is no budget', () => {
  const remote = leaseRemote('not json');
  const budget = readingBoatBudget(
    'finished',
    () => fetchBudgetLease(remote),
    () => NOW,
  );
  expect(budget().within).toBe(false);
});

test('the published member cap changes capacity without making a good budget unreadable', () => {
  for (const machine_limit of [null, 0, -1, 1.5, '10', 10]) {
    expect(budgetVerdict(lease({ ...reading(1), machine_limit }), NOW)).toMatchObject({
      within: true,
      machineLimit: machine_limit === 10 ? 10 : 20,
    });
  }
});
