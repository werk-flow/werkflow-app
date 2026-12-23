// Rule test: a run starts or reuses a Boat machine only while the published budget is fresh and more
// than its reserve is left, plan and wallet together; a budget it cannot read counts as over the
// budget (owner decision 2026-12-09: the wallet may pay, auto top-up stays off).
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';

import { budgetVerdict, fetchBudgetLease, readingBoatBudget } from './boat-budget';
import { gitEnvironment } from './git-environment';
import { temporaryDirectory } from '../temporary-directory';

const NOW = new Date('2026-12-05T10:00:00Z');

/** The `boat-starts` lease as ops/boat-starts.py publishes it, with `budget` in its state. */
function lease(budget: Record<string, unknown> | null) {
  return { holder: 'vm', until: '2026-12-05T10:20:00Z', state: { days: {}, budget } };
}

/** The budget after `spent` of the plan's $20 with `wallet` dollars in the wallet, as the counter publishes it. */
const reading = (spent: number, readAt = '2026-12-05T09:50:00Z', wallet = 0) => ({
  spent,
  cap: 20,
  wallet,
  left: Math.round((Math.max(20 - spent, 0) + wallet) * 100) / 100,
  reserve: 1,
  period_end: '2026-12-17T00:00:00Z',
  read_at: readAt,
  start_limit: 200,
  saved_snapshots: true,
});

test('more than the reserve left starts a machine, and the line names the spend, the money left and the period end', () => {
  expect(budgetVerdict(lease(reading(18.99)), NOW)).toEqual({
    within: true,
    machineLimit: 20,
    line: "$18.99 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and $1.01 is left with the wallet.",
  });
  // Once the plan's time is used, the wallet pays.
  expect(budgetVerdict(lease(reading(20, undefined, 1.01)), NOW).within).toBe(true);
});

test('at the reserve or less left, plan and wallet together, Boat starts nothing, and the line says until when', () => {
  const line =
    "$19.00 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and $1.00 is left with the wallet. Boat starts and reuses no machine at $1.00 or less left, until the period ends or the wallet is topped up.";
  expect(budgetVerdict(lease(reading(19)), NOW)).toEqual({ within: false, line });
  expect(budgetVerdict(lease(reading(20, undefined, 1)), NOW).within).toBe(false);
  // Boat's day of grace: the wallet is below 0.
  expect(budgetVerdict(lease(reading(20, undefined, -0.4)), NOW)).toEqual({
    within: false,
    line: "$20.00 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and -$0.40 is left with the wallet. Boat starts and reuses no machine at $1.00 or less left, until the period ends or the wallet is topped up.",
  });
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
    line: "the Boat budget was last read at 2026-12-05 09:39 UTC, not within the last 20 minutes, when $1.00 of the plan's $20.00 of Boat time was used and $19.00 was left with the wallet in the billing period that ends on 2026-12-17 00:00 UTC (Boat answered 403 to the limits read); a spend this run cannot read counts as over the budget.",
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
    // The counter's shape before the wallet joined the budget.
    lease({
      spent: 1,
      cap: 20,
      stop_at: 19,
      period_end: '2026-12-17T00:00:00Z',
      read_at: '2026-12-05T09:50:00Z',
    }),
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
