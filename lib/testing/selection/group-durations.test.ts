// The packing hint learns from passed CI results only, and keeps every registered group.
import { expect, test } from 'bun:test';
import type { CiResult } from '../ci/results';
import {
  fullRunGroupResults,
  refreshGroupDurations,
  withTestGrowth,
  type GroupDurations,
} from './group-durations';

const current: GroupDurations = {
  source: 'earlier runs',
  defaultSeconds: 90,
  groups: { 'golden:gg-00': 30, 'audit:lab:office': 140, 'audit:retired': 50 },
  componentTests: {},
};
const result = (groupId: string, status: string, seconds: number) => ({
  groupId,
  status,
  durationMs: seconds * 1000,
});

test('a registered group takes the median of its passed results, or keeps its recorded seconds', () => {
  const refreshed = refreshGroupDurations({
    current,
    results: [
      result('golden:gg-00', 'passed', 40),
      result('golden:gg-00', 'passed', 44),
      result('golden:gg-00', 'passed', 90),
      result('golden:p1-04', 'passed', 61.4),
    ],
    registered: ['golden:gg-00', 'audit:lab:office', 'golden:p1-04'],
    declared: {},
    source: 'new runs',
  });
  expect(refreshed.groups).toEqual({ 'audit:lab:office': 140, 'golden:gg-00': 44, 'golden:p1-04': 61 });
  expect(refreshed.source).toBe('new runs');
});

test('a failed or blocked result never counts, and a group no longer registered drops out', () => {
  const refreshed = refreshGroupDurations({
    current,
    results: [result('golden:gg-00', 'failed', 3), result('golden:p1-04', 'blocked', 1)],
    registered: ['golden:gg-00', 'golden:p1-04'],
    declared: {},
    source: 'new runs',
  });
  expect(refreshed.groups).toEqual({ 'golden:gg-00': 30 });
});

test('a component area that gained tests counts longer until its next recording, never shorter', () => {
  const recorded: GroupDurations = {
    ...current,
    groups: { 'ui:contracts:work': 300, 'ui:contracts:time': 200, 'golden:gg-00': 30 },
    componentTests: { 'ui:contracts:work': 100, 'ui:contracts:time': 100 },
  };
  const declared = { 'ui:contracts:work': 150, 'ui:contracts:time': 80 };
  expect(withTestGrowth(recorded, declared).groups).toEqual({
    'ui:contracts:work': 450,
    'ui:contracts:time': 200,
    'golden:gg-00': 30,
  });
  // Only the area with a new median takes the new count: the other's seconds stand for its old tests.
  const refreshed = refreshGroupDurations({
    current: recorded,
    results: [result('ui:contracts:work', 'passed', 440)],
    registered: ['ui:contracts:work', 'ui:contracts:time'],
    declared,
    source: 'new runs',
  });
  expect(refreshed.groups).toEqual({ 'ui:contracts:time': 200, 'ui:contracts:work': 440 });
  expect(refreshed.componentTests).toEqual({ 'ui:contracts:time': 100, 'ui:contracts:work': 150 });
});

test('the default for a group without a record is the upper quartile of the recorded seconds', () => {
  const seconds = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const refreshed = refreshGroupDurations({
    current,
    results: seconds.map((value, index) => result(`audit:group-${index}`, 'passed', value)),
    registered: seconds.map((_, index) => `audit:group-${index}`),
    declared: {},
    source: 'new runs',
  });
  expect(refreshed.defaultSeconds).toBe(70);
});

test('a refresh takes each shard of the newest ended full runs once, from a CI runner, and nothing else', () => {
  const receipt = (overrides: Partial<CiResult>): CiResult => ({
    version: 1,
    job: 'browser',
    shard: 1,
    event: 'full',
    tree: 'a'.repeat(40),
    commit: 'c'.repeat(40),
    base: null,
    status: 'passed',
    groups: [{ id: 'golden:gg-00', outcome: 'passed', durationMs: 40_000 }],
    planReason: 'Every browser group: Nightly run',
    reusedFrom: null,
    listGrowthApproved: false,
    producer: 'github-actions',
    runUrl: 'run-2',
    startedAt: '2026-11-20T01:00:00.000Z',
    completedAt: '2026-11-20T01:30:00.000Z',
    ...overrides,
  });
  const check = (runUrl: string, startedAt: string, event: CiResult['event'] = 'full'): CiResult =>
    receipt({ job: 'check', shard: null, groups: [], runUrl, startedAt, status: 'failed', event });
  const receipts = [
    receipt({
      runUrl: 'run-1',
      startedAt: '2026-11-19T01:00:00.000Z',
      groups: [{ id: 'golden:gg-00', outcome: 'passed', durationMs: 1 }],
    }),
    check('run-1', '2026-11-19T02:00:00.000Z'),
    // A shard of run 2 that a rerun of the same shard replaced: only the newer one counts.
    receipt({ groups: [{ id: 'golden:gg-00', outcome: 'passed', durationMs: 90_000 }] }),
    receipt({ startedAt: '2026-11-20T03:00:00.000Z', attempt: 2 }),
    receipt({
      job: 'components',
      groups: [{ id: 'ui:contracts:work', outcome: 'passed', durationMs: 20_000 }],
    }),
    check('run-2', '2026-11-20T04:00:00.000Z'),
    receipt({
      runUrl: 'run-3',
      startedAt: '2026-11-21T01:00:00.000Z',
      groups: [{ id: 'golden:gg-00', outcome: 'failed', durationMs: 3_000 }],
    }),
    // Run 3's shard 2 was rerun, and the rerun left only its start before the new Check ended: its
    // earlier sample does not come back.
    receipt({
      runUrl: 'run-3',
      shard: 2,
      startedAt: '2026-11-21T00:30:00.000Z',
      groups: [{ id: 'golden:p1-04', outcome: 'passed', durationMs: 5 }],
    }),
    receipt({
      runUrl: 'run-3',
      shard: 2,
      startedAt: '2026-11-21T01:30:00.000Z',
      status: 'running',
      completedAt: null,
      attempt: 2,
    }),
    check('run-3', '2026-11-21T02:00:00.000Z'),
    // Run 7 ended once, but its rerun runs: it counts again only once its new Check ends.
    receipt({
      runUrl: 'run-7',
      startedAt: '2026-11-21T05:00:00.000Z',
      groups: [{ id: 'golden:gg-00', outcome: 'passed', durationMs: 7 }],
    }),
    check('run-7', '2026-11-21T06:00:00.000Z'),
    receipt({
      runUrl: 'run-7',
      startedAt: '2026-11-21T07:00:00.000Z',
      attempt: 2,
      groups: [{ id: 'golden:gg-00', outcome: 'passed', durationMs: 8 }],
    }),
    // Still running, not a full run, or a workstation's: none counts.
    receipt({
      runUrl: 'run-4',
      startedAt: '2026-11-22T01:00:00.000Z',
      groups: [{ id: 'golden:p1-04', outcome: 'passed', durationMs: 9 }],
    }),
    receipt({
      event: 'integration',
      runUrl: 'run-5',
      groups: [{ id: 'golden:p1-04', outcome: 'passed', durationMs: 9 }],
    }),
    check('run-5', '2026-11-22T02:00:00.000Z', 'integration'),
    receipt({
      producer: null,
      runUrl: 'run-6',
      groups: [{ id: 'golden:p1-04', outcome: 'passed', durationMs: 9 }],
    }),
  ];
  const newest = fullRunGroupResults(receipts, 2);
  expect(newest.runs).toEqual(['run-2', 'run-3']);
  expect(newest.dates).toEqual(['2026-11-20', '2026-11-21']);
  expect(newest.results).toEqual([
    { groupId: 'golden:gg-00', status: 'passed', durationMs: 40_000 },
    { groupId: 'ui:contracts:work', status: 'passed', durationMs: 20_000 },
    { groupId: 'golden:gg-00', status: 'failed', durationMs: 3_000 },
  ]);
  const refreshed = refreshGroupDurations({
    current,
    results: newest.results,
    registered: ['golden:gg-00', 'ui:contracts:work'],
    declared: {},
    source: 'full runs',
  });
  expect(refreshed.groups).toEqual({ 'golden:gg-00': 40, 'ui:contracts:work': 20 });
});
