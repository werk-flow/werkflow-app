// Rule test: only `--compare` on a focused audit iteration records drift instead of failing on it, and such a
// run is no attempt of the repeat rule. A grep never decides it.
import { expect, test } from 'bun:test';
import { focusedKind } from '../boat/focused-on-boat';
import { comparisonGrep } from '../drift/compare-run';
import {
  evaluateFocusedIterationRerun,
  focusedIterationAttemptsSinceLastPass,
  validateRunRequest,
} from './run-policy';
import { parseRunnerArguments } from './runner-arguments';
import { COMPARED_SCREEN_ENV, comparedScreen, screenComparisonCommand } from './screen-comparison-run';

const audit = { WERKFLOW_TEST_LANE: 'iteration', WERKFLOW_TEST_SUITE: 'audit' };
const grep = comparisonGrep(['admin-kunden', 'buero-kunden']);

test('only a focused audit iteration with a compared screen records instead of asserting', () => {
  expect(comparedScreen({ ...audit, [COMPARED_SCREEN_ENV]: 'admin-kunden' })).toBe('admin-kunden');
  // The comparison's own grep, typed by hand, asserts as every other focused run does.
  expect(comparedScreen({ ...audit, WERKFLOW_TEST_GREP: grep })).toBeNull();
  for (const other of [
    { WERKFLOW_TEST_LANE: 'group' },
    { WERKFLOW_TEST_LANE: 'diagnostic' },
    { WERKFLOW_TEST_LANE: 'direct' },
    { WERKFLOW_TEST_SUITE: 'golden' },
  ])
    expect(comparedScreen({ ...audit, ...other, [COMPARED_SCREEN_ENV]: 'admin-kunden' })).toBeNull();
});

test('the runner refuses a compared screen in a diagnostic and in another suite', () => {
  const request = { target: 'local', grep, reuseRunKey: null, comparedScreen: 'admin-kunden' } as const;
  expect(validateRunRequest({ ...request, lane: 'iteration', suite: 'audit' })).toEqual([]);
  const refusal = '--compare is available only in a focused audit iteration; every other run asserts.';
  expect(validateRunRequest({ ...request, lane: 'iteration', suite: 'golden' })).toEqual([refusal]);
  expect(
    validateRunRequest({ ...request, lane: 'diagnostic', suite: 'audit', reuseRunKey: 'run-1' }),
  ).toEqual([refusal]);
});

test('a comparison runs on Boat as a capture, with its mode among the arguments the machine gets', () => {
  const args = ['--grep', grep, '--compare', 'admin-kunden'];
  expect(focusedKind(['iteration', 'audit', ...args], {})).toBe('capture');
  expect(parseRunnerArguments('iteration', args)).toEqual({ '--grep': grep, '--compare': 'admin-kunden' });
});

test('a passed comparison between two failures of one class does not reopen the repeat rule', () => {
  const selectedTestIds = ['@ACCEPT shk-betrieb admin-kunden'];
  const run = (runKey: string, status: string, command: string) => ({
    ...{ runKey, status, command, selectedTestIds },
    ...({ lane: 'iteration', suite: 'audit', target: 'local' } as const),
    classification: status === 'failed' ? ('product' as const) : null,
    classifiedAt: status === 'failed' ? '2026-12-31T08:00:00.000Z' : null,
  });
  const plain = `bun x playwright test --grep ${grep}`;
  const comparison = screenComparisonCommand('admin-kunden', plain);
  const attempts = (...runs: ReturnType<typeof run>[]) =>
    focusedIterationAttemptsSinceLastPass(runs, { suite: 'audit', target: 'local', selectedTestIds });
  const between = attempts(
    run('a', 'failed', plain),
    run('b', 'passed', comparison),
    run('c', 'failed', plain),
  );
  expect(between.map(({ runKey }) => runKey)).toEqual(['a', 'c']);
  expect(evaluateFocusedIterationRerun({ attemptsSinceLastPass: between }).allowed).toBe(false);
  // A failed comparison is no attempt either, and an ordinary pass still ends the series.
  expect(attempts(run('a', 'failed', comparison))).toEqual([]);
  expect(attempts(run('a', 'failed', plain), run('b', 'passed', plain))).toEqual([]);
});
