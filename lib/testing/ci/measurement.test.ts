// A job measures its own cost and reads the runner's measurement inputs without ever failing on
// them: an unreadable input is recorded as unknown, so the result still parses for Check.
import { expect, test } from 'bun:test';
import { measurementInputs, pullRequestsOf } from './measurement';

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
