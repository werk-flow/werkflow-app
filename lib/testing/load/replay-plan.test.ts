// Rule test: the replay of the morning clock-in sends what a page of that person sends, when it would.
import { createHash } from 'node:crypto';
import { expect, test } from 'bun:test';

import {
  arrivals,
  asPerson,
  hasExpectedRsc,
  lockWaits,
  operationIds,
  personalRequest,
  PATTERNS,
  planReplay,
  ROUNDS,
  shapeOf,
  summarize,
  surplus,
  unexplainedIds,
  type RecordedRequest,
  type StepId,
} from './replay-plan';

const id = (letter: string): string => `${letter.repeat(8)}-0000-4000-8000-${letter.repeat(12)}`;
const ann = {
  userId: id('a'),
  recordId: id('b'),
  jobIds: [id('1'), id('2')],
  jobNumbers: ['AUF-1', 'AUF-19'],
};
const ben = {
  userId: id('c'),
  recordId: id('d'),
  jobIds: [id('2'), id('3')],
  jobNumbers: ['AUF-19', 'AUF-3'],
};

const request = (
  startedAt: number,
  respondedAt: number | null,
  endedAt: number,
  step: StepId = 'open',
): RecordedRequest => ({
  step,
  shape: 'GET /dashboard',
  method: 'GET',
  target: 'app',
  path: '/dashboard',
  headers: {},
  body: null,
  status: 200,
  startedAt,
  respondedAt,
  endedAt,
});

test('a request waits for the last arrival before it, and never for one that started with it', () => {
  const plan = planReplay({
    requests: [
      request(100, 150, 300),
      request(180, 200, 220),
      request(180, 210, 250),
      request(320, null, 400),
      request(505, 510, 520),
      request(900, 950, 990, 'clock-in'),
    ],
    stepStartedAt: { open: 90, 'clock-in': 880, job: 2_000 },
    channel: { openedAt: 260, readyAt: 500 },
    buttonAt: 330,
  });
  expect(plan.requests.map((entry) => entry.trigger)).toEqual([
    { cause: { kind: 'step' }, gapMs: 10 },
    { cause: { kind: 'head', request: 0 }, gapMs: 30 },
    { cause: { kind: 'head', request: 0 }, gapMs: 30 },
    { cause: { kind: 'end', request: 0 }, gapMs: 20 },
    { cause: { kind: 'ready' }, gapMs: 5 },
    { cause: { kind: 'step' }, gapMs: 20 },
  ]);
  expect(plan.channel).toEqual({ cause: { kind: 'end', request: 2 }, gapMs: 10 });
  expect(plan.clockButton).toEqual({ cause: { kind: 'end', request: 0 }, gapMs: 30 });
});

test('what follows the confirmation is the catch-up, and only a clock read brings the clock button', () => {
  const plan = planReplay({
    requests: [
      request(100, 150, 200),
      { ...request(210, 280, 290), shape: 'GET /api/other' },
      request(505, 510, 520),
      request(530, 540, 550),
      request(910, 950, 990, 'clock-in'),
    ],
    stepStartedAt: { open: 90, 'clock-in': 900, job: 2_000 },
    channel: { openedAt: 260, readyAt: 500 },
    buttonAt: 300,
  });
  expect(plan.requests.map(({ catchUp }) => catchUp)).toEqual([false, false, true, true, false]);
  expect(plan.clockButton).toEqual({ cause: { kind: 'end', request: 0 }, gapMs: 100 });
});

test("a person's request carries only their own ids, a new operation and the matching _rsc", () => {
  const tree = encodeURIComponent(JSON.stringify(['', { children: [id('1'), id('a')] }]));
  const rsc = (value: string): string =>
    createHash('sha256').update(`0,0,${value},0`).digest().subarray(0, 12).toString('base64url');
  const path = `/auftraege/${id('1')}?_rsc=${rsc(tree)}`;
  const headers = { 'next-router-state-tree': tree };
  expect(hasExpectedRsc(path, headers)).toBe(true);
  expect(hasExpectedRsc(`/auftraege/${id('1')}?_rsc=other`, headers)).toBe(false);

  const body = `[{"organizationId":"${id('e')}","operationId":"${id('f')}","userId":"${id('a')}"}]`;
  expect(operationIds(body)).toEqual([id('f')]);
  const own = personalRequest({ path, headers, body }, ann, ben, id('9'));
  const ownTree = encodeURIComponent(JSON.stringify(['', { children: [id('2'), id('c')] }]));
  expect(own).toEqual({
    path: `/auftraege/${id('2')}?_rsc=${rsc(ownTree)}`,
    headers: { 'next-router-state-tree': ownTree },
    body: `[{"organizationId":"${id('e')}","operationId":"${id('9')}","userId":"${id('c')}"}]`,
  });
});

test('two people whose jobs overlap swap every id once', () => {
  expect(asPerson(`${id('1')} ${id('2')}`, ann, ben)).toBe(`${id('2')} ${id('3')}`);
  expect(unexplainedIds(`${id('a')} ${id('7')} ${id('7')}`, [id('a')])).toEqual([id('7')]);
  expect(asPerson('/auftraege/AUF-1 AUF-19 AUF-190', ann, ben)).toBe('/auftraege/AUF-19 AUF-3 AUF-190');
  expect(unexplainedIds('AUF-1 AUF-19', ann.jobNumbers.slice(0, 1))).toEqual(['AUF-19']);
});

test('a shape names the route and the kind of read, never an id or a value', () => {
  expect(shapeOf('GET', `/api/time-tracking-state?organizationId=${id('e')}&kind=clock`)).toBe(
    'GET /api/time-tracking-state?kind=clock',
  );
  expect(shapeOf('GET', `/auftraege/${id('1')}?_rsc=abc`)).toBe('GET /auftraege/:id');
  expect(shapeOf('GET', '/auftraege/AUF-19?_rsc=abc')).toBe('GET /auftraege/:number');
});

test('every pattern stands once in every position of a round', () => {
  for (const position of [0, 1, 2])
    expect(ROUNDS.map((round) => round[position]).sort()).toEqual([...PATTERNS].sort());
});

test('arrivals stay in order and inside the window', () => {
  const offsets = arrivals(35, 5_000);
  expect(offsets).toHaveLength(35);
  expect(offsets).toEqual([...offsets].sort((left, right) => left - right));
  expect(offsets[0]).toBeGreaterThanOrEqual(0);
  expect(offsets.at(-1)).toBeLessThan(5_000);
  expect(arrivals(35, 5_000)).toEqual(offsets);
});

test('the summary names measured values', () => {
  expect(summarize([50, 10, 30, 20, 40, 60, 70, 80, 90, 100])).toEqual({
    count: 10,
    median: 50,
    p90: 90,
    max: 100,
  });
  expect(summarize([])).toBeNull();
});

test('the difference of two request lists counts repeats', () => {
  expect(surplus(['a', 'a', 'b'], ['a', 'c'])).toEqual(['1 x a', '1 x b']);
});

test("a lock wait's length and table come from Postgres's log", () => {
  const log = [
    '172.18.0.5 2026-12-25 LOG:  process 71 still waiting for ShareLock on transaction 900 after 20.1 ms',
    '172.18.0.5 2026-12-25 DETAIL:  Process holding the lock: 70. Wait queue: 71.',
    '172.18.0.5 2026-12-25 LOG:  process 71 acquired ShareLock on transaction 900 after 43.512 ms',
    '172.18.0.5 2026-12-25 CONTEXT:  while updating tuple (0,7) in relation "time_timeline_revisions"',
    '172.18.0.5 2026-12-25 LOG:  process 80 acquired ExclusiveLock on advisory lock [5,0,42,1] after 350.0 ms',
    '172.18.0.5 2026-12-25 STATEMENT:  select 1',
  ].join('\n');
  expect(lockWaits(log)).toEqual([
    { ms: 43.512, lock: 'ShareLock on transaction', relation: 'time_timeline_revisions' },
    { ms: 350, lock: 'ExclusiveLock on advisory', relation: null },
  ]);
});
