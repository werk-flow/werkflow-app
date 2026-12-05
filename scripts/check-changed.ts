import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CHANGED_CHECK_BASE,
  changedCheckPlan,
  isChangedCheckFile,
  testSelectionSourcesOf,
  unitTestImportGraph,
} from '../lib/testing/runner/changed-check';
import { changedCheckSteps, runChangedCheck } from '../lib/testing/runner/changed-check-run';

// `bun run check:changed`: the fast check an agent runs before it pushes
// (docs/technical/testing.md, "Run checks while you work"). It runs Fast's
// static gates with format and lint scoped to the diff, syncs the shared
// local stack to main, and runs unit tests selected for the changed files,
// with those that reach a changed workspace package.
// Committed, uncommitted and untracked changes all count.
// It holds one of the machine's heavy slots until it exits (lib/testing/runner/heavy-slot.ts).
const repositoryRoot = resolve(import.meta.dir, '..');

function git(...args: string[]): string[] {
  return execFileSync('git', args, { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    .split('\0')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const [base] = git('merge-base', 'HEAD', CHANGED_CHECK_BASE);
if (!base) throw new Error(`No merge base with ${CHANGED_CHECK_BASE}; fetch it first.`);
const present = (file: string): boolean => isChangedCheckFile(repositoryRoot, file);
const changed = [
  ...new Set([
    ...git('diff', '--name-only', '--no-renames', '-z', base, '--'),
    ...git('ls-files', '--others', '--exclude-standard', '-z'),
  ]),
];
const selectionSources = testSelectionSourcesOf(
  git(
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    'lib/*.test.ts',
    'lib/*.test.tsx',
    'lib/*.test.mjs',
    'packages/*.test.ts',
    'packages/*.test.tsx',
    'packages/*.test.mjs',
    'apps/mobile/src/*.test.ts',
    'apps/mobile/src/*.test.tsx',
    'lib/conventions/*.ts',
    'lib/conventions/*.tsx',
    'lib/conventions/*.mjs',
  ),
  present,
  (file) => readFileSync(resolve(repositoryRoot, file), 'utf8'),
);
// Select package tests and the app tests that reach their changed modules.
const importGraph = changed.some((file) => file.startsWith('packages/'))
  ? unitTestImportGraph(
      repositoryRoot,
      [...git('ls-files', '-z'), ...git('ls-files', '--others', '--exclude-standard', '-z')].filter(present),
      selectionSources,
    )
  : new Map<string, string[]>();
const plan = changedCheckPlan(changed, present, selectionSources, repositoryRoot, importGraph);

console.info(
  `[check:changed] ${changed.length} changed files since ${base.slice(0, 12)} (merge base with ${CHANGED_CHECK_BASE}); ${plan.unitTests.length} unit test files.`,
);
process.exitCode = await runChangedCheck(changedCheckSteps(plan), repositoryRoot);
