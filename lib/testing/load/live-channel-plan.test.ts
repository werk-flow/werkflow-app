// Rule test: what a page's channel events say about its time without live changes.
import { expect, test } from 'bun:test';

import {
  ALL_TABLES,
  BLOCKS,
  allGotten,
  counted,
  deliveryOf,
  GIVEN_UP,
  pageFacts,
  realtimeFailures,
  repeatedConfirmations,
  tablesOf,
  type ChannelEvent,
} from './live-channel-plan';

test('a page that is confirmed once lacks live changes only until then', () => {
  expect(
    pageFacts([
      { atMs: 80, kind: 'joined' },
      { atMs: 400, kind: 'ready' },
    ]),
  ).toEqual({
    readyMs: 400,
    confirmedAtMs: [400],
    joins: 1,
    withoutChangesMs: 400,
    readyAtEnd: true,
    reasons: [],
  });
});

test('a page that leaves and joins again counts each join, one reason per failure and every gap', () => {
  expect(
    pageFacts([
      { atMs: 100, kind: 'joined' },
      { atMs: 5_100, kind: 'left' },
      { atMs: 5_200, kind: 'joined' },
      { atMs: 6_000, kind: 'refused', text: 'Too many database timeouts' },
      { atMs: 6_000, kind: 'left' },
      { atMs: 6_100, kind: 'joined' },
      { atMs: 10_000, kind: 'ready' },
      { atMs: 30_000, kind: 'interrupted', text: 'CHANNEL_ERROR' },
      { atMs: 40_000, kind: 'joined' },
      { atMs: 50_000, kind: 'ready' },
    ]),
  ).toEqual({
    readyMs: 10_000,
    confirmedAtMs: [10_000, 50_000],
    joins: 4,
    withoutChangesMs: 30_000,
    readyAtEnd: true,
    reasons: [GIVEN_UP, 'Too many database timeouts', 'CHANNEL_ERROR'],
  });
});

test('a page that is confirmed after its minute lacked live changes for the whole of it', () => {
  const facts = pageFacts([
    { atMs: 80, kind: 'joined' },
    { atMs: 70_000, kind: 'ready' },
  ]);
  expect(facts).toMatchObject({ readyMs: 70_000, withoutChangesMs: 60_000, readyAtEnd: true });
  expect(pageFacts([])).toMatchObject({ readyMs: null, withoutChangesMs: 60_000, readyAtEnd: false });
});

test('every group of the first pass runs a second time under the same pool', () => {
  const key = (pool: number) => (group: object) => JSON.stringify({ pool, ...group });
  const runs = counted(BLOCKS.flatMap(({ pool, groups }) => groups.map(key(pool))));
  expect(runs.map(([, count]) => count)).toEqual(runs.map(() => 2));
  expect(tablesOf(ALL_TABLES)).toHaveLength(ALL_TABLES - 1);
  expect(new Set(tablesOf(20)).size).toBe(19);
});

test("Realtime's log gives its failures without a person's claims", () => {
  const id = '6f1c2f0e-8a55-4b3e-9d58-0a4b6c7d8e9f';
  expect(
    realtimeFailures([
      '06:54:24.820 request_id=GPR [info] HEAD /api/ping',
      '06:55:48.086 [notice]     :alarm_handler: {:clear, :system_memory_high_watermark}',
      `06:56:00.001 project=realtime-dev [warning] Slow query of ${id} took 5000ms`,
      '06:56:00.002 [error] IncreaseSubscriptionConnectionPool: Too many database timeouts',
      '06:56:00.003 [warning] Re-connecting to PostgreSQL with params: [%{claims: %{"email" => "a@b.c"}}]',
      '  process info: [registered_name: []]',
    ]),
  ).toEqual([
    'warning: Slow query of <id> took nms',
    'error: IncreaseSubscriptionConnectionPool: Too many database timeouts',
    'warning: Re-connecting to PostgreSQL with params',
  ]);
});

test('a page confirmed twice on one channel names what Realtime logged just before', () => {
  const openedAt = Date.UTC(2026, 0, 5, 7, 0, 0);
  const twice: ChannelEvent[] = [
    { atMs: 100, kind: 'joined' },
    { atMs: 500, kind: 'ready' },
    { atMs: 5_500, kind: 'ready' },
  ];
  const again: ChannelEvent[] = [
    { atMs: 500, kind: 'ready' },
    { atMs: 600, kind: 'interrupted' },
    { atMs: 5_500, kind: 'ready' },
  ];
  const pages = [
    { openedAt, events: twice },
    { openedAt, events: again },
    { openedAt: openedAt + 60_000, events: twice },
  ];
  const log = ['07:00:03.100 project=realtime-dev [warning] Found new oids %{', '07:00:30.000 [error] Later'];
  expect(repeatedConfirmations(pages, log)).toEqual([
    { page: 1, atMs: 5_500, afterMs: 5_000, reason: 'warning: Found new oids %{' },
    { page: 3, atMs: 5_500, afterMs: 5_000, reason: 'no reason found' },
  ]);
});

test('a change counts for each page confirmed as it was made: its delay, or lost with the log', () => {
  const madeAt = Date.UTC(2026, 0, 5, 7, 0, 0);
  const change = (mark: number, delay: number) => ({ mark, committedAt: madeAt, receivedAt: madeAt + delay });
  const pages = [
    { changes: [change(5_000, 90), change(9_000, 40)] },
    { changes: [change(9_000, 700)] },
    { changes: [] },
  ];
  const log = ['07:00:12.100 [error] PoolingReplicationError: gone', '07:02:00.000 [error] Later'];
  expect(deliveryOf(pages, { mark: 5_000.4, madeAt, confirmed: [0, 1] }, log)).toEqual({
    confirmed: 2,
    delaysMs: [90],
    lost: [{ page: 2, reason: 'error: PoolingReplicationError: gone' }],
  });
  expect(allGotten(pages, { mark: 5_000.4, madeAt, confirmed: [0, 1] })).toBe(false);
  expect(allGotten(pages, { mark: 9_000, madeAt, confirmed: [0, 1] })).toBe(true);
});
