// Rule test: why a page got no live channel, told from what the page, Realtime and Postgres recorded.
import { expect, test } from 'bun:test';

import {
  cancelledJoins,
  isDecided,
  missStillPossible,
  readableLog,
  runAnswer,
  verdictOf,
  type PoolSample,
  type RoundEvidence,
} from './join-verdict';
import { ALL_TABLES, GIVEN_UP, type ChannelEvent } from './live-channel-plan';

const samples = (busy: number): PoolSample[] =>
  Array.from({ length: 200 }, (_, index) => ({ at: index * 100, connections: 4, busy }));
const page = (...events: ChannelEvent[]) => ({ openedAt: 0, events });
const ready = page({ kind: 'joined', atMs: 100 }, { kind: 'ready', atMs: 900 });
const refused = page(
  { kind: 'joined', atMs: 100 },
  { kind: 'refused', atMs: 3_000, text: 'Too many database timeouts' },
  { kind: 'left', atMs: 3_001 },
);
const givenUp = page(
  { kind: 'joined', atMs: 100 },
  { kind: 'left', atMs: 5_100 },
  { kind: 'joined', atMs: 5_200 },
  { kind: 'ready', atMs: 6_000 },
);
const round = (over: Partial<RoundEvidence>): RoundEvidence => ({
  ...{ pages: [ready], log: [], joins: { calls: ALL_TABLES, meanMs: 5 } },
  ...{ cancelled: 0, pool: samples(4), longestJoinMs: 900 },
  ...over,
});

test('a round in which every join was confirmed decides neither reason', () => {
  expect(verdictOf(round({}))).toMatchObject({ waits: 'no failed join', limitAdds: 'no failed join' });
});

test('a join refused for timeouts while every connection was busy waited for one', () => {
  const verdict = verdictOf(round({ pages: [ready, refused] }));
  expect(verdict).toMatchObject({ waits: 'confirmed', limitAdds: 'refuted', other: [] });
  expect(verdict.failed).toHaveLength(1);
  expect(verdict.failed[0]).toMatchObject({ page: 2, how: 'refused after timeouts', allBusy: 1 });
});

test('a join that is too slow by itself is no proof of waiting', () => {
  const pages = [refused];
  expect(verdictOf(round({ pages, cancelled: 1 })).waits).toBe('not decided');
  expect(verdictOf(round({ pages, longestJoinMs: 10_000 })).waits).toBe('not decided');
  expect(verdictOf(round({ pages, joins: { calls: 0, meanMs: 50 } })).waits).toBe('not decided');
  expect(verdictOf(round({ pages, pool: [] })).waits).toBe('not decided');
});

test('free connections refute waiting, unless Realtime names timeouts all the same', () => {
  const free = verdictOf(round({ pages: [givenUp], pool: samples(1) }));
  expect(free).toMatchObject({ waits: 'refuted', limitAdds: 'refuted', other: [GIVEN_UP] });
  const log = ['10:00:00.000 [error] IncreaseSubscriptionConnectionPool: Too many database timeouts'];
  expect(verdictOf(round({ pages: [refused], pool: samples(1), log })).waits).toBe('not decided');
});

test("the app's limit adds to it only when a join it gave up was written after all", () => {
  const joins = (count: number) => ({ calls: count * ALL_TABLES, meanMs: 5 });
  expect(verdictOf(round({ pages: [givenUp], joins: joins(2) })).limitAdds).toBe('confirmed');
  expect(verdictOf(round({ pages: [givenUp], joins: joins(1) })).limitAdds).toBe('refuted');
  expect(verdictOf(round({ pages: [givenUp], joins: joins(2), cancelled: 1 })).limitAdds).toBe('not decided');
});

test('another failure refutes both and is named', () => {
  const broken = page({ kind: 'joined', atMs: 100 }, { kind: 'interrupted', atMs: 200, text: 'CLOSED' });
  const verdict = verdictOf(round({ pages: [broken] }));
  expect(verdict).toMatchObject({ waits: 'refuted', limitAdds: 'refuted', other: ['CLOSED'] });
});

test('a round with a rebalancing line is marked', () => {
  const log = ['10:00:00.000 [warning] Rebalancing Postgres Changes replication for a closer region'];
  expect(verdictOf(round({ log })).rebalanced).toBe(true);
});

test('one round confirms a reason, only all rounds refute it, and rounds without a failure leave it open', () => {
  const whole = verdictOf(round({}));
  const waited = verdictOf(round({ pages: [refused] }));
  const unclear = verdictOf(round({ pages: [refused], cancelled: 1 }));
  const broken = page({ kind: 'joined', atMs: 100 }, { kind: 'interrupted', atMs: 200, text: 'CLOSED' });
  const other = verdictOf(round({ pages: [broken] }));
  expect(runAnswer([whole], 'waits')).toBe('no failed join');
  expect(runAnswer([whole, other, waited], 'waits')).toBe('confirmed');
  expect(runAnswer([whole, other], 'waits')).toBe('refuted');
  expect(runAnswer([other, unclear], 'waits')).toBe('not decided');
  expect(runAnswer([{ ...waited, rebalanced: true }], 'waits')).toBe('no failed join');
  expect([[whole], [unclear], [waited], [other]].map(isDecided)).toEqual([false, false, true, true]);
});

test('only cancelled statements of a join count', () => {
  const cancelled = '2026 ERROR:  canceling statement due to statement timeout';
  const log = [cancelled, '2026 STATEMENT:  with sub_tables as (', cancelled, '2026 STATEMENT:  select 1'];
  expect(cancelledJoins(log.join('\n'))).toBe(1);
});

test('the remaining chance of a miss falls with the number of tries', () => {
  expect(missStillPossible(0)).toBe(1);
  expect(missStillPossible(3)).toBeCloseTo(0.632, 3);
  expect(missStillPossible(105)).toBeCloseTo(0.028, 3);
});

test('the kept log names no person', () => {
  expect(
    readableLog(['10:00:00.000 [error] a@b.example eyJhbGci.x.y', 'connect parameters: [claims: %{"sub"}]']),
  ).toEqual(['10:00:00.000 [error] <address> <token>', 'connect parameters <left out>']);
});
