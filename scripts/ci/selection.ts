import { execFileSync } from 'node:child_process';
import { changesOnlyRows, REGISTRY_ROWS } from '../../lib/testing/selection/ci-plan';
import {
  lockfileChange,
  packageJsonChange,
  type DependencyChange,
  workspaceLockChange,
} from '../../lib/testing/selection/dependency-change';
import { PHONE_WORKSPACE } from '../../lib/testing/selection/device-selection';
import { prepareRepositoryPlan } from '../../lib/testing/selection/repository-plan';
import { getTestGroups } from '../../lib/testing/selection/test-groups';
import { z } from '../../lib/zod';

type SelectionDiff = { kind: 'change'; base: string; head: string } | { kind: 'full'; reason: string };

type GitRead = (...args: string[]) => string;

/**
 * The files the change touches since its merge base with the base commit, the changed
 * registries whose change stays inside their rows, and the effect of each changed dependency file;
 * undefined when git cannot say.
 * @internal Tests exercise unreadable patch metadata without discarding a readable Git diff.
 */
export function changedSince(
  git: GitRead,
  base: string,
  head: string,
):
  | {
      files: string[];
      rowChanges: string[];
      dependencies: Record<string, DependencyChange>;
      installedPatches: string[];
      /** Why bun.lock changes what the phone app installs, or undefined. */
      phoneDependency: string | undefined;
    }
  | undefined {
  try {
    const mergeBase = git('merge-base', base, head).trim();
    const files = git('diff', '--name-only', '--no-renames', '-z', mergeBase, head, '--')
      .split('\0')
      .filter(Boolean);
    return {
      files,
      rowChanges: files.filter((file) => rowsOnly(git, mergeBase, head, file)),
      dependencies: dependencyChanges(git, mergeBase, head, files),
      installedPatches: files.some((file) => file.startsWith('patches/'))
        ? [mergeBase, head].flatMap((commit) => patchPaths(git, commit))
        : [],
      phoneDependency: files.includes('bun.lock') ? phoneDependency(git, mergeBase, head) : undefined,
    };
  } catch (error) {
    // -- Undefined selects the conservative full plan rather than omitting unknown changes.
    console.warn(
      `[ci-plan] Cannot diff against ${JSON.stringify(base)}: ${JSON.stringify(error instanceof Error ? error.message : String(error))}`,
    );
    return undefined;
  }
}

/** A lock that is new or gone at either end counts as a change of the phone app's packages. */
function phoneDependency(git: GitRead, mergeBase: string, head: string): string | undefined {
  try {
    return workspaceLockChange(
      git('show', `${mergeBase}:bun.lock`),
      git('show', `${head}:bun.lock`),
      PHONE_WORKSPACE,
    );
  } catch {
    // -- The reason selects the device jobs, so an unreadable lock never skips them.
    return 'bun.lock is new or gone';
  }
}

const patchManifest = z.object({ patchedDependencies: z.record(z.string(), z.string()).optional() });

function patchPaths(git: GitRead, commit: string): string[] {
  try {
    const { patchedDependencies } = patchManifest.parse(JSON.parse(git('show', `${commit}:package.json`)));
    return Object.values(patchedDependencies ?? {}).map((path) => path.replace(/^\.\//, ''));
  } catch {
    // -- Unknown patch registration grants no cost exemption; changed patch paths still select the full plan.
    return [];
  }
}

/** A dependency file that is new or gone at either end cannot be read, so it runs every group. */
function dependencyChanges(
  git: GitRead,
  mergeBase: string,
  head: string,
  files: readonly string[],
): Record<string, DependencyChange> {
  const classifiers = { 'package.json': packageJsonChange, 'bun.lock': lockfileChange };
  return Object.fromEntries(
    Object.entries(classifiers)
      .filter(([file]) => files.includes(file))
      .map(([file, classify]) => {
        try {
          return [file, classify(git('show', `${mergeBase}:${file}`), git('show', `${head}:${file}`))];
        } catch {
          return [file, { effect: 'every-group', reason: `${file} is new or gone` }];
        }
      }),
  );
}

/** A registry that is new or gone at either end is no row change. */
function rowsOnly(git: GitRead, mergeBase: string, head: string, file: string): boolean {
  if (!REGISTRY_ROWS[file]) return false;
  try {
    return changesOnlyRows(file, git('show', `${mergeBase}:${file}`), git('show', `${head}:${file}`));
  } catch {
    return false;
  }
}

/**
 * Bind the repository planner to Git ranges. The checkout supplies the registry and execution graph
 * for each replay, while the two commits supply its changed files and dependency evidence.
 */
export async function prepareSelection(repository: string) {
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repository, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const groups = getTestGroups(repository);
  const paths = git('ls-files', '--cached', '--others', '--exclude-standard', '-z')
    .split('\0')
    .filter(Boolean);
  const planner = await prepareRepositoryPlan(repository, groups, paths);
  return (diff: SelectionDiff) => {
    const change = diff.kind === 'change' ? changedSince(git, diff.base, diff.head) : { files: [] };
    const plan = planner(change, diff.kind === 'full' ? diff.reason : undefined);
    return {
      groups,
      plan: plan.plan,
      fast: plan.fast,
      durations: plan.durations,
      get invoices() {
        return plan.invoices;
      },
      get devices() {
        return plan.devices;
      },
      readable: change !== undefined,
    };
  };
}
