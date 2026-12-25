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
// read a changed file, by the selection of `check:changed`. The unit preload fails a test that reads
// a file selection would not pick it for (lib/testing/runner/repository-listing-guard.ts), so the
// rest cannot see the change. Without a readable base the whole unit suite runs.
// Usage: bun scripts/ci/text-tests.ts <base commit>
const repositoryRoot = resolve(import.meta.dir, '../..');
const base = process.argv[2];

const git = (...args: string[]): string[] =>
  execFileSync('git', args, { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);

function selectedTests(): string[] | undefined {
  if (!base) return undefined;
  let changed: string[];
  try {
    changed = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--');
  } catch {
    // -- Undefined runs the whole suite, so an unreadable diff leaves no test out.
    return undefined;
  }
  const present = (file: string): boolean => isChangedCheckFile(repositoryRoot, file);
  const sources = testSelectionSourcesOf(git('ls-files', '-z', ...SELECTION_SOURCES), present, (file) =>
    readFileSync(resolve(repositoryRoot, file), 'utf8'),
  );
  return changedCheckPlan(changed, present, sources).unitTests;
}

const tests = selectedTests();
console.info(
  `[text-tests] ${tests ? `${tests.length} unit test files read the change.` : 'The base is unreadable: the whole unit suite runs.'}`,
);
if (tests?.length !== 0)
  process.exitCode =
    spawnSync(process.execPath, ['scripts/run-unit-tests.ts', ...(tests ?? [])], {
      cwd: repositoryRoot,
      stdio: 'inherit',
    }).status ?? 1;
