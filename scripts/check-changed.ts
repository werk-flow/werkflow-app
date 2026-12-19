import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SELECTION_SOURCES,
  changedCheckBaseBranch,
  changedCheckBaseCommit,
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

/** The base branch of this branch's open pull request, read with gh; null without one. */
function openPullRequestBase(): string | null {
  const [branch] = git('branch', '--show-current');
  if (!branch) return null;
  const found = spawnSync(
    'gh',
    [
      'api',
      '--paginate',
      `repos/{owner}/{repo}/pulls?state=open&head={owner}:${encodeURIComponent(branch)}`,
      '--jq',
      '.[].base.ref',
    ],
    { cwd: repositoryRoot, encoding: 'utf8', timeout: 30_000 },
  );
  if (found.status === 0) return found.stdout.split('\n')[0]?.trim() || null;
  console.warn(`[check:changed] gh could not read the pull request of ${branch}: ${found.stderr.trim()}`);
  return null;
}

/** The base branch and its tip; a wrong argument or a HEAD that lacks the tip ends the check. */
function checkedBase(): { branch: string; source: string; commit: string } {
  try {
    const { branch, source } = changedCheckBaseBranch(process.argv.slice(2), openPullRequestBase);
    if (source === 'default')
      console.warn(
        `[check:changed] No --base and no open pull request: checking against origin/${branch}. Pass --base <branch> when the work merges into another branch.`,
      );
    if (spawnSync('git', ['fetch', '--quiet', 'origin', branch], { cwd: repositoryRoot }).status !== 0)
      console.warn(`[check:changed] git fetch failed; using origin/${branch} as last fetched.`);
    return { branch, source, commit: changedCheckBaseCommit(repositoryRoot, branch) };
  } catch (error) {
    console.error(`[check:changed] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

const baseBranch = checkedBase();
const base = baseBranch.commit;
const present = (file: string): boolean => isChangedCheckFile(repositoryRoot, file);
const changed = [
  ...new Set([
    ...git('diff', '--name-only', '--no-renames', '-z', base, '--'),
    ...git('ls-files', '--others', '--exclude-standard', '-z'),
  ]),
];
const selectionSources = testSelectionSourcesOf(
  git('ls-files', '--cached', '--others', '--exclude-standard', '-z', ...SELECTION_SOURCES),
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
const plan = changedCheckPlan(changed, present, selectionSources, importGraph);

console.info(
  `[check:changed] ${changed.length} changed files since ${base.slice(0, 12)} (tip of origin/${baseBranch.branch}, from the ${baseBranch.source}); ${plan.unitTests.length} unit test files.`,
);
process.exitCode = await runChangedCheck(changedCheckSteps(plan), repositoryRoot);
