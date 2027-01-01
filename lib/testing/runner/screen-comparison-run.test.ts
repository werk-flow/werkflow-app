// Rule test: `--compare <screen>` takes no other option, and only the command it records marks its run.
// check:changed scans scripts/run-playwright.ts
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { focusedKind } from '../boat/focused-on-boat';
import { temporaryDirectory } from '../temporary-directory';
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
  ['iteration audit --grep drift --compare admin-kunden', {}, ALONE],
  ['iteration golden --compare admin-kunden', {}, FOCUSED],
  [
    'iteration audit --compare admin-kunden',
    { WERKFLOW_UPDATE_VISUAL_REFERENCES: '1' },
    '--compare writes no visual reference',
  ],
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

test('a comparison runs on Boat as a capture', () => {
  expect(focusedKind(['iteration', 'audit', '--compare', 'admin-kunden'], {})).toBe('capture');
});
