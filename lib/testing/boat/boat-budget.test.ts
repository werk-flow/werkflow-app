// Rule test: a run starts a Boat machine only while the published budget is fresh, more
// than its reserve is left of the plan and the day's share still takes a run of its kind; a budget it
// cannot read counts as over the budget (owner decision 2026-12-23: the wallet stays untouched).
import { expect, test } from 'bun:test';

import { boatUse, budgetVerdict as verdictFor, readingBoatBudget } from './boat-budget';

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

test('at the reserve or less left of the plan Boat starts nothing, whatever the wallet holds and the run is for', () => {
  const line =
    "$19.00 of the plan's $20.00 of Boat time is used this billing period, which ends on 2026-12-17 00:00 UTC, and $1.00 is left. Boat starts no machine at $1.00 or less left, until the period ends. The wallet stays untouched: whether it may pay is the owner's decision.";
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
  expect(budgetVerdict(lease(reading(1, '2026-12-05T10:02:01Z')), NOW).within).toBe(false);
  const ended = { ...reading(1), period_end: '2026-12-05T10:00:00Z' };
  expect(budgetVerdict(lease(ended), NOW).within).toBe(false);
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

test('a lease it cannot fetch is a budget it cannot read', () => {
  const budget = readingBoatBudget(
    'finished',
    () => {
      throw new Error('fatal: could not read Username for https://github.com');
    },
    () => NOW,
  );
  expect(budget()).toEqual({
    within: false,
    line: "the Boat budget could not be read from werkflow-planning's refs/leases/boat-starts; a spend this run cannot read counts as over the budget.",
  });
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

test('a budget that reached its reserve since the last fetch refuses after a minute', () => {
  let now = NOW;
  let spent = 2;
  const budget = readingBoatBudget(
    'finished',
    () => lease(reading(spent)),
    () => now,
  );
  expect(budget().within).toBe(true);
  spent = 19;
  now = new Date(NOW.getTime() + 60_000);
  expect(budget().within).toBe(false);
});
