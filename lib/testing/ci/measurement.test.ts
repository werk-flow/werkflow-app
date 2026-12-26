// A job measures its own cost and reads the runner's measurement inputs without ever failing on
// them: an unreadable input is recorded as unknown, so the result still parses for Check.
import { expect, test } from 'bun:test';
import { jobCost, measurementInputs, pullRequestsOf } from './measurement';
import type { CiResult } from './results';

const T0 = Date.parse('2026-11-21T08:00:00.000Z');
const MINUTE = 60_000;
const at = (minute: number): string => new Date(T0 + minute * MINUTE).toISOString();

test('a job cost counts a shard server start as setup, and no gate step', () => {
  const result: CiResult = {
    version: 1,
    job: 'browser',
    shard: 1,
    event: 'integration',
    tree: 'c'.repeat(40),
    commit: 'c'.repeat(40),
    base: null,
    status: 'passed',
    groups: [],
    planReason: 'Selection by diff',
    reusedFrom: null,
    listGrowthApproved: false,
    producer: 'github-actions',
    runUrl: 'https://ci.example/runs/1',
    startedAt: at(10),
    completedAt: at(30),
  };
  const groups: CiResult['groups'] = [
    { id: 'step:server', outcome: 'passed', durationMs: 4 * MINUTE },
    { id: 'golden:p1-01', outcome: 'passed', durationMs: 12 * MINUTE },
  ];
  expect(jobCost({ ...result, groups }, true)).toEqual({
    machineStart: true,
    setupMs: 4 * MINUTE,
    wallMs: 20 * MINUTE,
  });
  expect(jobCost({ ...result, groups, completedAt: null }, false)).toEqual({
    machineStart: false,
    setupMs: 4 * MINUTE,
    wallMs: null,
  });
  // A clock set back while the job ran leaves a readable result.
  expect(jobCost({ ...result, completedAt: at(9) }, true).wallMs).toBe(0);
});

test('a pull request list is numbers or a merge-queue ref; anything else is unreadable', () => {
  expect(pullRequestsOf(undefined)).toEqual([]);
  expect(pullRequestsOf('12')).toEqual([12]);
  expect(pullRequestsOf('14,15,14')).toEqual([14, 15]);
  expect(pullRequestsOf(`refs/heads/gh-readonly-queue/main/pr-568-${'a'.repeat(40)}`)).toEqual([568]);
  for (const value of [
    '0',
    '12,',
    'pr-12',
    '#12',
    '9007199254740992',
    `refs/heads/gh-readonly-queue/main/pr-0-${'a'.repeat(40)}`,
  ])
    expect([value, 'unreadable' in pullRequestsOf(value)]).toEqual([value, true]);
});

test('an unreadable measurement input warns and records unknown, so it never fails a job', () => {
  const { warnings, ...unknown } = measurementInputs({
    CI_PRS: 'twelve',
    CI_RUN_ATTEMPT: '9007199254740992',
  });
  expect(unknown).toEqual({ prs: [], attempt: null });
  // An unset CI_RUN_ATTEMPT still means the first attempt.
  expect(measurementInputs({}).attempt).toBe(1);
  expect(warnings.map((warning) => warning.split(' ')[0])).toEqual(['CI_PRS', 'CI_RUN_ATTEMPT']);
  expect(measurementInputs({ CI_PRS: '12', CI_RUN_ATTEMPT: '2' })).toEqual({
    prs: [12],
    attempt: 2,
    warnings: [],
  });
});
