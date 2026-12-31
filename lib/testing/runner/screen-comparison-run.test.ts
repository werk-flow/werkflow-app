// Rule test: `--compare <screen>` chooses its own captures and takes no other option, only the command it
// records marks its run, and such a run is no attempt of the repeat rule.
// check:changed scans scripts/run-playwright.ts
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { focusedKind } from '../boat/focused-on-boat';
import { temporaryDirectory } from '../temporary-directory';
import {
  comparisonProblems,
  evaluateFocusedIterationRerun,
  focusedIterationAttemptsSinceLastPass,
  validateRunRequest,
} from './run-policy';
import { parseRunnerArguments } from './runner-arguments';
import { comparedScreen, screenComparisonCommand } from './screen-comparison-run';

const audit = { lane: 'iteration', suite: 'audit' } as const;
const command = screenComparisonCommand('admin-kunden');

test('only the recorded command of a focused audit iteration marks a comparison', () => {
  expect(comparedScreen({ ...audit, command })).toBe('admin-kunden');
  // The comparison's own selection, typed by hand, asserts as every other focused run does.
  const typed = 'bun x playwright test --grep @ACCEPT shk-betrieb (?:admin-kunden)(?:\\s|$)';
  expect(comparedScreen({ ...audit, command: typed })).toBeNull();
  for (const other of [{ lane: 'group' }, { lane: 'diagnostic' }, { lane: 'direct' }, { suite: 'golden' }])
    expect(comparedScreen({ ...audit, ...other, command })).toBeNull();
});

const ALONE = "--compare <screen> takes exactly that screen's company captures and no other option.";
const FOCUSED = '--compare is available only in a focused audit iteration; every other run asserts.';
test.each([
  ['--grep=drift', ALONE],
  ['--target=cloud', ALONE],
  ['--reuse-run=run-1', ALONE],
  ['references.spec.ts', 'Unsupported runner argument references.spec.ts'],
  ['--project=smoke', 'Unsupported runner argument --project'],
])('a comparison takes no %s beside it', (other, refusal) => {
  expect(() => parseRunnerArguments('iteration', ['--compare', 'admin-kunden', other])).toThrow(refusal);
});

test.each([
  ['iteration audit --grep drift --compare admin-kunden', {}, ALONE],
  ['iteration golden --compare admin-kunden', {}, FOCUSED],
  [
    'iteration audit --compare admin-kunden',
    { WERKFLOW_UPDATE_VISUAL_REFERENCES: '1' },
    '--compare writes no visual reference',
  ],
  ['iteration audit --compare admin-nirgends', {}, 'has no capture of the screen "admin-nirgends"'],
])('the runner refuses "%s" before Boat is asked', (args, environment, refusal) => {
  // The empty home holds no Boat key, so a run that got as far as Boat would name the missing key.
  const { status, stderr } = spawnSync(process.execPath, ['scripts/run-playwright.ts', ...args.split(' ')], {
    cwd: join(import.meta.dir, '../../..'),
    encoding: 'utf8',
    env: {
      NODE_ENV: process.env.NODE_ENV,
      PATH: process.env.PATH,
      HOME: temporaryDirectory('no-boat-key-'),
      ...environment,
    },
  });
  expect(status).toBe(1);
  expect(stderr).toContain(refusal);
});

test('where the run starts, the same refusals hold', () => {
  const request = { ...audit, target: 'local', grep: 'x', reuseRunKey: null } as const;
  const compared = { ...request, comparedScreen: 'admin-kunden' };
  expect(validateRunRequest(compared)).toEqual([]);
  expect(validateRunRequest({ ...compared, suite: 'golden' })).toEqual([FOCUSED]);
  expect(validateRunRequest({ ...compared, referenceUpdate: true })).toHaveLength(1);
  expect(comparisonProblems({ lane: 'group', referenceUpdate: true })).toEqual([]);
});

test('a comparison runs on Boat as a capture, with its mode among the arguments the machine gets', () => {
  expect(focusedKind(['iteration', 'audit', '--compare', 'admin-kunden'], {})).toBe('capture');
  expect(parseRunnerArguments('iteration', ['--compare', 'admin-kunden'])).toEqual({
    '--compare': 'admin-kunden',
  });
});

test('a passed comparison between two failures of one class does not reopen the repeat rule', () => {
  const selectedTestIds = ['@ACCEPT shk-betrieb admin-kunden'];
  const run = (runKey: string, status: string, started: string) => ({
    ...{ runKey, status, command: started, selectedTestIds },
    ...({ ...audit, target: 'local' } as const),
    classification: status === 'failed' ? ('product' as const) : null,
    classifiedAt: status === 'failed' ? '2026-12-31T08:00:00.000Z' : null,
  });
  const plain = 'bun x playwright test --grep @ACCEPT shk-betrieb admin-kunden';
  const attempts = (...runs: ReturnType<typeof run>[]) =>
    focusedIterationAttemptsSinceLastPass(runs, { suite: 'audit', target: 'local', selectedTestIds });
  const between = attempts(run('a', 'failed', plain), run('b', 'passed', command), run('c', 'failed', plain));
  expect(between.map(({ runKey }) => runKey)).toEqual(['a', 'c']);
  expect(evaluateFocusedIterationRerun({ attemptsSinceLastPass: between }).allowed).toBe(false);
  // A failed comparison is no attempt either, and an ordinary pass still ends the series.
  expect(attempts(run('a', 'failed', command))).toEqual([]);
  expect(attempts(run('a', 'failed', plain), run('b', 'passed', plain))).toEqual([]);
});
