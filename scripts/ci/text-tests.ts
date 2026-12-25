import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SELECTION_SOURCES,
  changedCheckPlan,
  isChangedCheckFile,
  testSelectionSourcesOf,
} from '../../lib/testing/runner/changed-check';

// The unit tests of a text-only diff in CI (`step:text-tests`, scripts/ci/job.ts fast): those that
// read a file changed since the merge base, by the selection of `check:changed`. The unit preload
// fails a test that reads a file selection would not pick it for
// (lib/testing/runner/repository-listing-guard.ts), so the rest cannot see the change. A base git
// cannot read fails the step.
// Usage: bun scripts/ci/text-tests.ts <base commit>
const repositoryRoot = resolve(import.meta.dir, '../..');
const base = process.argv[2];
if (!base) throw new Error('Usage: bun scripts/ci/text-tests.ts <base commit>');

const git = (...args: string[]): string[] =>
  execFileSync('git', args, { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
const present = (file: string): boolean => isChangedCheckFile(repositoryRoot, file);

const changed = git('diff', '--name-only', '--no-renames', '-z', `${base}...HEAD`, '--');
const sources = testSelectionSourcesOf(git('ls-files', '-z', ...SELECTION_SOURCES), present, (file) =>
  readFileSync(resolve(repositoryRoot, file), 'utf8'),
);
const { unitTests } = changedCheckPlan(changed, present, sources);
console.info(`[text-tests] ${unitTests.length} unit test files read the ${changed.length} changed files.`);
// Without a file named, the runner would run the whole suite.
if (unitTests.length)
  process.exitCode =
    spawnSync(process.execPath, ['scripts/run-unit-tests.ts', ...unitTests], {
      cwd: repositoryRoot,
      stdio: 'inherit',
    }).status ?? 1;
