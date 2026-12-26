// check:changed scans .github/workflows/ci.yml
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  changedTestsFirstBlock,
  ciBrowserHoldUntil,
  ciBrowserStartWaitMs,
  CI_BROWSER_JOB_TIMEOUT_MS,
  CI_JOB_STOP_GRACE_MS,
  CI_FAST_JOB_TIMEOUT_MS,
  CI_MIDNIGHT_HOLD_MAX_MS,
  holdOutsideMidnightWindow,
  MIDNIGHT_START_WINDOW,
  midnightProofHoldUntil,
  midnightStartWaitMs,
  overlapsNeighbours,
  runGroupSchedule,
} from './group-schedule';
import { workflowsFolder } from '../ci-workflow';

const MINUTE_MS = 60_000;
const WINDOW_MS = MIDNIGHT_START_WINDOW.leadMs + MIDNIGHT_START_WINDOW.trailMs;
/** A summer day: Berlin midnight of 2026-07-02 is 2026-07-01T22:00Z. */
const SUMMER_MIDNIGHT = Date.parse('2026-07-01T22:00:00Z');

test('a browser group starts at once outside the midnight window', () => {
  for (const offset of [-12 * 60, -MIDNIGHT_START_WINDOW.leadMs / MINUTE_MS - 1, 10, 11, 12 * 60])
    expect(midnightStartWaitMs(new Date(SUMMER_MIDNIGHT + offset * MINUTE_MS))).toBe(0);
  expect(midnightStartWaitMs(new Date(SUMMER_MIDNIGHT + MIDNIGHT_START_WINDOW.trailMs))).toBe(0);
});

test('inside the window a group waits until ten minutes after Berlin midnight, never longer than the window', () => {
  const opening = SUMMER_MIDNIGHT - MIDNIGHT_START_WINDOW.leadMs;
  expect(midnightStartWaitMs(new Date(opening - 1))).toBe(0);
  expect(midnightStartWaitMs(new Date(opening))).toBe(WINDOW_MS);
  expect(midnightStartWaitMs(new Date(opening + 1))).toBe(WINDOW_MS - 1);
  expect(midnightStartWaitMs(new Date(SUMMER_MIDNIGHT))).toBe(MIDNIGHT_START_WINDOW.trailMs);
  expect(midnightStartWaitMs(new Date(SUMMER_MIDNIGHT + MIDNIGHT_START_WINDOW.trailMs - 1))).toBe(1);
});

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

test('locally the wait logs its reason and resume time, and the run signal cancels it', async () => {
  const lines: string[] = [];
  const controller = new AbortController();
  const waiting = holdOutsideMidnightWindow({
    localStack: undefined,
    launch: async () => undefined,
    groupId: 'audit:wave-1:a3',
    ci: false,
    signal: controller.signal,
    log: (line) => lines.push(line),
    now: () => new Date(SUMMER_MIDNIGHT - MINUTE_MS),
  });
  controller.abort();
  await expect(waiting).rejects.toThrow();
  expect(lines).toEqual([
    "audit:wave-1:a3: Berlin time is inside the midnight start window (23:40 to 00:10), where a group's business date can change or its day is too young; waiting 11 min until 2026-07-01T22:10:00.000Z (00:10 Berlin).",
  ]);
  expect(
    await holdOutsideMidnightWindow({
      localStack: undefined,
      launch: async () => undefined,
      groupId: 'golden:gg-00',
      ci: false,
      signal: AbortSignal.abort(),
      log: (line) => lines.push(line),
      now: () => new Date(SUMMER_MIDNIGHT + 12 * 60 * MINUTE_MS),
    }),
  ).toBeUndefined();
  expect(lines).toHaveLength(1);
});

test('in CI a group inside the window is blocked at once as a harness result, and starts outside it', async () => {
  const hold = (instant: number): Promise<string | undefined> =>
    // A live signal: a CI hold that slept would never settle within the test.
    holdOutsideMidnightWindow({
      localStack: undefined,
      launch: async () => undefined,
      groupId: 'audit:visual:acceptance:sets',
      ci: true,
      signal: new AbortController().signal,
      log: () => expect.unreachable('CI logs no wait'),
      now: () => new Date(instant),
    });
  // Browser 2 of run 41137727269 reached its group at 23:43 Berlin and waited 27 minutes.
  expect(await hold(SUMMER_MIDNIGHT - 17 * MINUTE_MS)).toBe(
    "harness, midnight start window: Berlin time is inside the midnight start window (23:40 to 00:10), where a group's business date can change or its day is too young. A CI job's timeout would count the 27 min wait, so the group did not run; rerun the failed job after 2026-07-01T22:10:00.000Z (00:10 Berlin).",
  );
  const opening = SUMMER_MIDNIGHT - MIDNIGHT_START_WINDOW.leadMs;
  expect(await hold(opening)).toStartWith('harness, midnight start window:');
  expect(await hold(SUMMER_MIDNIGHT + MIDNIGHT_START_WINDOW.trailMs - 1)).toStartWith(
    'harness, midnight start window:',
  );
  expect(await hold(opening - 1)).toBeUndefined();
  expect(await hold(SUMMER_MIDNIGHT + MIDNIGHT_START_WINDOW.trailMs)).toBeUndefined();
});

test('a CI run that starts inside the window holds until it closes, so no group is blocked', () => {
  // Runs 41360164346 and 42123492074 started at 00:03 and 23:40 Berlin, and every browser group was blocked.
  for (const started of ['2026-11-01T23:03:13Z', '2026-11-05T22:40:37Z']) {
    const holdUntil = ciBrowserHoldUntil(new Date(started));
    expect(holdUntil?.toISOString().slice(11)).toBe('23:10:00.000Z');
    expect(holdUntil && midnightStartWaitMs(holdUntil)).toBe(0);
  }
});

test('a CI run holds from one Fast and one Browser job timeout before the window, for at most the longest hold', () => {
  const opening =
    SUMMER_MIDNIGHT - MIDNIGHT_START_WINDOW.leadMs - CI_FAST_JOB_TIMEOUT_MS - CI_BROWSER_JOB_TIMEOUT_MS;
  const closes = SUMMER_MIDNIGHT + MIDNIGHT_START_WINDOW.trailMs;
  expect(ciBrowserHoldUntil(new Date(opening - 1))).toBeUndefined();
  expect(ciBrowserHoldUntil(new Date(opening))?.getTime()).toBe(closes);
  expect(closes - opening).toBe(CI_MIDNIGHT_HOLD_MAX_MS);
  expect(ciBrowserHoldUntil(new Date(closes - 1))?.getTime()).toBe(closes);
  expect(ciBrowserHoldUntil(new Date(closes))).toBeUndefined();
});

test("a Browser job of an unheld plan never reaches a group inside the window, even after Fast's whole timeout", () => {
  // Every minute of the days around both daylight-saving changes.
  for (const firstDay of ['2026-03-27T00:00:00Z', '2026-10-23T00:00:00Z']) {
    const first = Date.parse(firstDay);
    for (let start = first; start < first + 4 * 24 * 60 * MINUTE_MS; start += MINUTE_MS) {
      if (ciBrowserHoldUntil(new Date(start))) continue;
      // The job's last instant counts: a group that reaches the window then would be blocked.
      const latest = CI_FAST_JOB_TIMEOUT_MS + CI_BROWSER_JOB_TIMEOUT_MS - 1;
      for (const elapsed of [0, CI_BROWSER_JOB_TIMEOUT_MS / 3, latest])
        expect(midnightStartWaitMs(new Date(start + elapsed))).toBe(0);
    }
  }
});

test('a Browser job starts later than Fast allows only when it ends, stop grace included, before the window opens, else once it closes', () => {
  // A job stopped at its timeout may run CI_JOB_STOP_GRACE_MS longer before SIGKILL.
  expect(CI_JOB_STOP_GRACE_MS).toBe(10_000);
  const opening =
    SUMMER_MIDNIGHT - MIDNIGHT_START_WINDOW.leadMs - CI_BROWSER_JOB_TIMEOUT_MS - CI_JOB_STOP_GRACE_MS;
  const closes = SUMMER_MIDNIGHT + MIDNIGHT_START_WINDOW.trailMs;
  expect(ciBrowserStartWaitMs(new Date(opening - 1))).toBe(0);
  expect(ciBrowserStartWaitMs(new Date(opening))).toBe(closes - opening);
  expect(ciBrowserStartWaitMs(new Date(closes - 1))).toBe(1);
  expect(ciBrowserStartWaitMs(new Date(closes))).toBe(0);
  // Every minute of the days around both daylight-saving changes: a job that may start reaches no
  // group inside the window before its timeout, and a waiting one starts as the window closes.
  for (const firstDay of ['2026-03-27T00:00:00Z', '2026-10-23T00:00:00Z']) {
    const first = Date.parse(firstDay);
    for (let start = first; start < first + 4 * 24 * 60 * MINUTE_MS; start += MINUTE_MS) {
      const waitMs = ciBrowserStartWaitMs(new Date(start));
      const startsAt = start + waitMs;
      if (waitMs) expect(midnightStartWaitMs(new Date(startsAt - 1))).toBeGreaterThan(0);
      const latest = CI_BROWSER_JOB_TIMEOUT_MS + CI_JOB_STOP_GRACE_MS - 1;
      for (const elapsed of [0, CI_BROWSER_JOB_TIMEOUT_MS / 3, latest])
        expect(midnightStartWaitMs(new Date(startsAt + elapsed))).toBe(0);
    }
  }
});

test('ci.yml keeps the timeouts the hold is built on', () => {
  const workflow = readFileSync(resolve(import.meta.dir, '../../..', workflowsFolder(), 'ci.yml'), 'utf8');
  const timeoutOf = (job: string): number =>
    Number(new RegExp(`\\n  ${job}:\\n(?:    .*\\n|\\n)*?    timeout-minutes: (\\d+)`).exec(workflow)?.[1]);
  expect(timeoutOf('browser') * MINUTE_MS).toBe(CI_BROWSER_JOB_TIMEOUT_MS);
  expect(timeoutOf('fast') * MINUTE_MS).toBe(CI_FAST_JOB_TIMEOUT_MS);
  expect(timeoutOf('midnight') * MINUTE_MS).toBeGreaterThan(CI_MIDNIGHT_HOLD_MAX_MS);
});

test('a midnight proof holds for the asked minutes and never on a branch that ships', () => {
  const now = new Date(SUMMER_MIDNIGHT + 12 * 60 * MINUTE_MS);
  const proof = (minutes: string, ref = 't3/ci-midnight-waits'): Date =>
    midnightProofHoldUntil({ now, minutes, ref });
  expect(proof('7').getTime()).toBe(now.getTime() + 7 * MINUTE_MS);
  for (const ref of ['main', 'production'])
    expect(() => proof('7', ref)).toThrow(`A midnight proof run never runs on ${ref}.`);
  for (const minutes of ['0', '-1', '1.5', 'soon', '106'])
    expect(() => proof(minutes)).toThrow('A midnight proof holds 1 to 105 minutes.');
});

test('a single worker keeps plan order across exclusive groups and duration differences', async () => {
  const visits: string[] = [];
  await runGroupSchedule({
    entries: ['static', 'audit-a', 'audit-b', 'freshness', 'audit-c', 'sql'],
    jobs: 1,
    canOverlap: (entry) => entry.startsWith('audit'),
    seconds: (entry) => (entry === 'audit-c' ? 100 : 1),
    run: async (entry) => {
      visits.push(entry);
    },
  });
  expect(visits).toEqual(['static', 'audit-a', 'audit-b', 'freshness', 'audit-c', 'sql']);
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

test('releasing the company fixtures starts standalone and E5 together on idle workers', async () => {
  const events: string[] = [];
  await runGroupSchedule({
    entries: ['company', 'standalone', 'e5'],
    jobs: 4,
    canOverlap: () => true,
    sharedFixtures: (entry) => {
      if (entry === 'company') return ['ki', 'support'];
      return [entry === 'standalone' ? 'support' : 'ki'];
    },
    run: async (entry) => {
      events.push(entry);
      await Promise.resolve();
      events.push(entry + ' done');
    },
  });
  expect(events).toEqual(['company', 'company done', 'standalone', 'e5', 'standalone done', 'e5 done']);
});

test('workers are bounded below by one and above by the requested count', async () => {
  let active = 0;
  let maximum = 0;
  await runGroupSchedule({
    entries: ['a', 'b', 'c', 'd'],
    jobs: 0,
    canOverlap: () => true,
    run: async () => {
      active++;
      maximum = Math.max(maximum, active);
      await Promise.resolve();
      active--;
    },
  });
  expect(maximum).toBe(1);
  await runGroupSchedule({
    entries: ['a', 'b', 'c', 'd'],
    jobs: 3,
    canOverlap: () => true,
    run: async () => {
      active++;
      maximum = Math.max(maximum, active);
      await new Promise((done) => setImmediate(done));
      active--;
    },
  });
  expect(maximum).toBe(3);
});

test('a failed result does not suppress unrelated entries; unexpected runner errors wait for active work', async () => {
  const outcomes: string[] = [];
  await runGroupSchedule({
    entries: ['failed', 'passed'],
    jobs: 1,
    canOverlap: () => true,
    run: async (entry) => {
      outcomes.push(entry);
    },
  });
  expect(outcomes).toEqual(['failed', 'passed']);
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

test('changed-spec-first: a lower tier finishes on every worker before the next tier starts', async () => {
  const started: string[] = [];
  const finished: string[] = [];
  const tierOf = (entry: string): number => (entry.startsWith('changed') ? 0 : 1);
  await runGroupSchedule({
    entries: ['changed-a', 'changed-b', 'product-a', 'product-b'],
    jobs: 3,
    canOverlap: () => true,
    tier: tierOf,
    run: async (entry) => {
      started.push(entry);
      if (tierOf(entry) === 1) expect(finished).toEqual(expect.arrayContaining(['changed-a', 'changed-b']));
      await Promise.resolve();
      finished.push(entry);
    },
  });
  expect(started).toEqual(['changed-a', 'changed-b', 'product-a', 'product-b']);
});

test('a failed changed-spec group blocks the later tier for this attempt and names the failed groups', () => {
  expect(changedTestsFirstBlock([])).toBeUndefined();
  expect(changedTestsFirstBlock(['golden:p1-13', 'audit:wave-2:p1-13'])).toBe(
    'Changed-spec tier failed (audit:wave-2:p1-13, golden:p1-13); the groups selected only by product scope wait for its repair.',
  );
});

test('static gates, the unit suite and component contracts overlap; SQL and exclusive browser groups run alone', () => {
  for (const kind of ['static', 'unit', 'ui', 'audit', 'golden'])
    expect(overlapsNeighbours(kind, false)).toBe(true);
  for (const kind of ['audit', 'golden']) expect(overlapsNeighbours(kind, true)).toBe(false);
  for (const kind of ['sql', 'canary']) expect(overlapsNeighbours(kind, false)).toBe(false);
});
