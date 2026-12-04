// Rule test: a run starts or reuses a Boat machine only while the published spend of this billing
// period is fresh and below where Boat stops; a spend it cannot read counts as over the budget
// (owner decision 2026-12-04, "Cap at $20 a month").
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

const reading = (spent: number, readAt = '2026-12-05T09:50:00Z') => ({
  spent,
  cap: 20,
  stop_at: 19,
  period_end: '2026-12-17T00:00:00Z',
  read_at: readAt,
});

test('a fresh spend below the stop starts a machine and names the spend and the period end', () => {
  expect(budgetVerdict(lease(reading(18.99)), NOW)).toEqual({
    within: true,
    line: '$18.99 of the $20.00 Boat budget is spent this billing period, which ends on 2026-12-17 00:00 UTC.',
  });
});

test('at the stop, Boat starts nothing, and the line names the budget, the spend and the period end', () => {
  const line =
    '$19.00 of the $20.00 Boat budget is spent this billing period, which ends on 2026-12-17 00:00 UTC. Boat starts no machine from $19.00, so runs already going stay inside the budget.';
  expect(budgetVerdict(lease(reading(19)), NOW)).toEqual({ within: false, line });
  expect(budgetVerdict(lease(reading(23.5)), NOW).within).toBe(false);
  // A stop the counter set above its cap still stops at the cap.
  expect(budgetVerdict(lease({ ...reading(20), stop_at: 25 }), NOW).within).toBe(false);
});

test('a spend read over 20 minutes ago counts as over the budget, with the last read failure', () => {
  expect(budgetVerdict(lease(reading(1, '2026-12-05T09:40:00Z')), NOW).within).toBe(true);
  expect(
    budgetVerdict(
      lease({ ...reading(1, '2026-12-05T09:39:59Z'), error: 'Boat answered 403 to the limits read' }),
      NOW,
    ),
  ).toEqual({
    within: false,
    line: 'the Boat budget was last read at 2026-12-05 09:39 UTC, over 20 minutes ago (Boat answered 403 to the limits read); a spend this run cannot read counts as over the budget of $20.00.',
  });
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

test('a repository the remote reads as JSON it cannot parse is no budget', () => {
  const remote = leaseRemote('not json');
  const budget = readingBoatBudget(
    () => fetchBudgetLease(remote),
    () => NOW,
  );
  expect(budget().within).toBe(false);
});
