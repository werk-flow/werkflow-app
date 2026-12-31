// check:changed scans .github/workflows/ci.yml
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  clockPastMidnight,
  CI_BROWSER_JOB_TIMEOUT_MS,
  CI_JOB_STOP_GRACE_MS,
  MIDNIGHT_START_WINDOW,
  midnightStartWaitMs,
  overlapsNeighbours,
  runGroupSchedule,
} from './group-schedule';
import { WORKFLOWS_FOLDER } from '../ci-workflow';
import { resolveBusinessDate } from './business-date';

const MINUTE_MS = 60_000;

test('Berlin midnight is found on the days around both daylight-saving changes', () => {
  // Each entry is a Berlin midnight in UTC. The changes fall on 2026-03-29 and 2026-10-25 at 02:00/03:00 local time.
  for (const midnight of [
    '2026-03-28T23:00:00Z', // Sunday of the spring change, still UTC+1
    '2026-03-29T22:00:00Z', // Monday after it, UTC+2
    '2026-10-24T22:00:00Z', // Sunday of the autumn change, still UTC+2
    '2026-10-25T23:00:00Z', // Monday after it, UTC+1
  ]) {
    const instant = Date.parse(midnight);
    expect(midnightStartWaitMs(new Date(instant - 5 * MINUTE_MS))).toBe(15 * MINUTE_MS);
    expect(midnightStartWaitMs(new Date(instant + 9 * MINUTE_MS))).toBe(MINUTE_MS);
    expect(midnightStartWaitMs(new Date(instant + MIDNIGHT_START_WINDOW.trailMs))).toBe(0);
    expect(midnightStartWaitMs(new Date(instant - MIDNIGHT_START_WINDOW.leadMs - 1))).toBe(0);
  }
});

test("no shard of a GitHub-hosted runner sees its business date change, whatever minute it starts, and its moved clock is never behind the run's", () => {
  for (const firstDay of ['2026-03-27T00:00:00Z', '2026-10-23T00:00:00Z']) {
    const first = Date.parse(firstDay);
    for (let start = first; start < first + 4 * 24 * 60 * MINUTE_MS; start += MINUTE_MS) {
      const clock = (clockPastMidnight(new Date(start)) ?? new Date(start)).getTime();
      expect(clock).toBeGreaterThanOrEqual(start);
      const last = clock + CI_BROWSER_JOB_TIMEOUT_MS + CI_JOB_STOP_GRACE_MS - 1;
      for (const instant of [clock, (clock + last) / 2, last])
        expect(midnightStartWaitMs(new Date(instant))).toBe(0);
      expect(resolveBusinessDate(undefined, new Date(last))).toBe(
        resolveBusinessDate(undefined, new Date(clock)),
      );
    }
  }
});

test('a hosted browser shard moves its clock once its end, stop grace included, reaches the midnight window', () => {
  // 20 minutes before midnight the window opens; the job takes 45 minutes and 10 seconds at most.
  expect(clockPastMidnight(new Date('2026-07-01T22:54:49+02:00'))).toBeUndefined();
  expect(clockPastMidnight(new Date('2026-07-01T22:54:50+02:00'))).toBeDefined();
});

test('ci.yml keeps the Browser timeout the start rule is built on', () => {
  const workflow = readFileSync(resolve(import.meta.dir, '../../..', WORKFLOWS_FOLDER, 'ci.yml'), 'utf8');
  const timeoutOf = (job: string): number =>
    Number(new RegExp(`\\n  ${job}:\\n(?:    .*\\n|\\n)*?    timeout-minutes: (\\d+)`).exec(workflow)?.[1]);
  expect(timeoutOf('browser') * MINUTE_MS).toBe(CI_BROWSER_JOB_TIMEOUT_MS);
});

test('workers take the longest eligible group across exclusive entries and leave each exclusive group alone', async () => {
  const starts: string[] = [];
  const active = new Set<string>();
  let maximum = 0;
  const exclusive = new Set(['freshness', 'sql']);
  await runGroupSchedule({
    entries: ['short', 'freshness', 'ki-second', 'sql', 'long', 'ki-first'],
    jobs: 2,
    seconds: (entry) => ['short', 'long', 'ki-second', 'ki-first'].indexOf(entry),
    sharedFixtures: (entry) => (entry.startsWith('ki') ? ['ki'] : []),
    canOverlap: (entry) => !exclusive.has(entry),
    run: async (entry) => {
      starts.push(entry);
      active.add(entry);
      maximum = Math.max(maximum, active.size);
      if (exclusive.has(entry)) expect(active.size).toBe(1);
      if (entry === 'ki-second') expect(active.has('ki-first')).toBe(false);
      if (entry === 'long' || entry === 'short') expect(active.has('ki-first')).toBe(true);
      if (entry === 'ki-first') await new Promise((done) => setImmediate(done));
      else await Promise.resolve();
      active.delete(entry);
    },
  });
  expect(maximum).toBe(2);
  expect(starts).toEqual(['ki-first', 'long', 'short', 'ki-second', 'freshness', 'sql']);
});

test('KI and support can run together but a visual group needs both fixtures free', async () => {
  const events: string[] = [];
  await runGroupSchedule({
    entries: ['ki', 'visual', 'support'],
    jobs: 3,
    canOverlap: () => true,
    sharedFixtures: (entry) => (entry === 'visual' ? ['ki', 'support'] : [entry]),
    run: async (entry) => {
      events.push(entry);
      if (entry === 'support') await new Promise((done) => setImmediate(done));
      else await Promise.resolve();
      events.push(entry + ' done');
    },
  });
  expect(events).toEqual(['ki', 'support', 'ki done', 'support done', 'visual', 'visual done']);
});

test('SQL and exclusive browser groups run alone; the other groups overlap', () => {
  for (const kind of ['static', 'unit', 'ui', 'audit', 'golden'])
    expect(overlapsNeighbours(kind, false), kind).toBe(true);
  expect(overlapsNeighbours('sql', false)).toBe(false);
  expect(overlapsNeighbours('golden', true)).toBe(false);
});

test('an unexpected runner error waits for active work and starts nothing more', async () => {
  let peerFinished = false;
  await expect(
    runGroupSchedule({
      entries: ['crash', 'peer'],
      jobs: 2,
      canOverlap: () => true,
      run: async (entry) => {
        if (entry === 'crash') throw new Error('runner failed');
        await Promise.resolve();
        peerFinished = true;
      },
    }),
  ).rejects.toThrow('runner failed');
  expect(peerFinished).toBe(true);
  // After a runner error no worker claims another entry.
  const started: string[] = [];
  await expect(
    runGroupSchedule({
      entries: ['crash', 'active', 'later'],
      jobs: 2,
      canOverlap: () => true,
      run: async (entry) => {
        started.push(entry);
        if (entry === 'crash') throw new Error('runner failed');
        await new Promise((done) => setImmediate(done));
      },
    }),
  ).rejects.toThrow('runner failed');
  expect(started).toEqual(['crash', 'active']);
});
