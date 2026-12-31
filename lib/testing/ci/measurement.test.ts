// A job measures its own cost and reads the runner's measurement inputs without ever failing on
// them: an unreadable input is recorded as unknown, so the result still parses for Check.
import { expect, test } from 'bun:test';
import { jobCost, measurementInputs, pullRequestsOf } from './measurement';
import type { CiResult } from './results';

const T0 = Date.parse('2026-11-21T08:00:00.000Z');
const MINUTE = 60_000;
const at = (minute: number): string => new Date(T0 + minute * MINUTE).toISOString();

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
