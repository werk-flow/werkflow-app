import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { workflowsFolder } from '../../lib/testing/ci-workflow';
import { captureInputSnapshot } from '../../lib/testing/evidence/group-evidence';
import { createGroupQualification } from '../../lib/testing/evidence/group-qualification';
import {
  actionJobsOf,
  CI_JOB_BODIES,
  changesOnlyRows,
  ciPlan,
  REGISTRY_ROWS,
  runnerModules,
  scriptsCiRuns,
} from '../../lib/testing/selection/ci-plan';
import {
  lockfileChange,
  packageJsonChange,
  type DependencyChange,
} from '../../lib/testing/selection/dependency-change';
import { eInvoiceReason } from '../../lib/testing/selection/e-invoice-selection';
import { fastTierPlan, tailwindScan } from '../../lib/testing/selection/fast-tier';
import { readGroupDurations } from '../../lib/testing/selection/group-durations';
import { integrationCost } from '../../lib/testing/selection/integration-cost';
import { renderedSurfaceFiles, surfaceRoots } from '../../lib/testing/selection/surface-closure';
import { getTestGroups } from '../../lib/testing/selection/test-groups';
import { z } from '../../lib/zod';

type SelectionDiff = { kind: 'change'; base: string; head: string } | { kind: 'full'; reason: string };

type GitRead = (...args: string[]) => string;

/**
 * The files the change touches since its merge base with the base commit, the changed
 * registries whose change stays inside their rows, and the effect of each changed dependency file;
 * undefined when git cannot say.
 */
function changedSince(
  git: GitRead,
  base: string,
  head: string,
):
  | {
      files: string[];
      rowChanges: string[];
      dependencies: Record<string, DependencyChange>;
      installedPatches: string[];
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
    };
  } catch (error) {
    console.warn(
      `[ci-plan] Cannot diff against ${JSON.stringify(base)}: ${JSON.stringify(error instanceof Error ? error.message : String(error))}`,
    );
    return undefined;
  }
}

const patchManifest = z.object({ patchedDependencies: z.record(z.string(), z.string()).optional() });

function patchPaths(git: GitRead, commit: string): string[] {
  try {
    const { patchedDependencies } = patchManifest.parse(JSON.parse(git('show', `${commit}:package.json`)));
    return Object.values(patchedDependencies ?? {}).map((path) => path.replace(/^\.\//, ''));
  } catch {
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

/** Read the checkout's selection inputs once, then plan the requested Git ranges against them. */
export async function prepareSelection(repository: string) {
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repository, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

  const groups = getTestGroups(repository);
  const qualification = createGroupQualification(repository, groups, captureInputSnapshot(repository));
  const rendered = renderedSurfaceFiles(qualification.graph, surfaceRoots(repository));
  const durations = readGroupDurations(repository);
  const read = (path: string): string => readFileSync(join(repository, path), 'utf8');
  // The workflow, its actions and the job bodies name the scripts CI runs; a file that cannot be read
  // stops the plan.
  const actions = Object.fromEntries(
    readdirSync(join(repository, '.github/actions')).map((action) => [
      action,
      read(`.github/actions/${action}/action.yml`),
    ]),
  );
  const ciScripts = scriptsCiRuns(
    [read(`${workflowsFolder()}/ci.yml`), ...Object.values(actions), ...CI_JOB_BODIES.map(read)],
    z.object({ scripts: z.record(z.string(), z.string()) }).parse(JSON.parse(read('package.json'))).scripts,
  );
  const groupInputs = groups.map((group) => ({
    id: group.id,
    kind: group.kind,
    files: group.files,
    scopes: group.scopes,
    executionInputs: qualification.qualify(group).executionInputs ?? [],
    trigger: group.changeTrigger,
    renderedFiles: rendered.get(group.id),
  }));
  const actionJobs = actionJobsOf(read(`${workflowsFolder()}/ci.yml`), actions);
  const runners = runnerModules(qualification.graph, ciScripts);
  const tailwindScans = await tailwindScan(read('app/globals.css'), repository);
  return (diff: SelectionDiff) => {
    const change = diff.kind === 'change' ? changedSince(git, diff.base, diff.head) : undefined;
    const plan = ciPlan({
      groups: groupInputs,
      changedFiles: diff.kind === 'change' ? change?.files : [],
      rowChanges: change?.rowChanges ?? [],
      dependencies: change?.dependencies ?? {},
      actionJobs,
      installedPatches: change?.installedPatches ?? [],
      fullRun: diff.kind === 'full' ? diff.reason : undefined,
      runnerModules: runners,
      durations,
    });
    const fast = fastTierPlan({
      groups,
      graph: qualification.graph,
      // A dependency change that moves only lint and type packages selects no group of its own.
      changedFiles:
        diff.kind === 'change' ? change?.files.filter((file) => !plan.tooling.lintOnly.includes(file)) : [],
      fullReason: plan.fullReason,
      everyGroupOf: plan.tooling.fast,
      rowChanges: change?.rowChanges ?? [],
      tailwindScans,
    });

    const invoices = eInvoiceReason({
      graph: qualification.graph,
      changedFiles: diff.kind === 'change' ? change?.files : [],
      lintOnly: plan.tooling.lintOnly,
      fullReason: plan.fullReason,
      toolingReason: plan.tooling.invoices,
    });
    return {
      groups,
      plan,
      fast,
      invoices,
      durations,
      readable: diff.kind === 'full' || change !== undefined,
      cost: integrationCost(plan, fast, durations),
    };
  };
}
