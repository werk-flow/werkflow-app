import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from '../../zod';
import { workflowsFolder } from '../ci-workflow';
import { isDocumentationInput, sourceImportGraph } from '../evidence/group-evidence';
import { groupExecutionInputs, groupExecutionRoots } from '../evidence/group-qualification';
import {
  actionJobsOf,
  CI_JOB_BODIES,
  prepareCiPlan,
  runnerGraphRoots,
  runnerModules,
  scriptsCiRuns,
} from './ci-plan';
import type { DependencyChange } from './dependency-change';
import { E_INVOICE_GRAPH_ROOTS, eInvoiceReason } from './e-invoice-selection';
import { FAST_TIER_GRAPH_ROOTS, prepareFastTier, tailwindScan } from './fast-tier';
import { readGroupDurations } from './group-durations';
import { RUNTIME_LOADED_SUPPORT } from './group-selection';
import { renderedSurfaceFiles, surfaceRoots } from './surface-closure';
import type { TestGroup } from './test-groups';

type RepositoryDiff = {
  files: readonly string[];
  rowChanges?: readonly string[];
  dependencies?: Readonly<Record<string, DependencyChange>>;
};

type RepositoryPlan = {
  plan: ReturnType<ReturnType<typeof prepareCiPlan>>;
  fast: ReturnType<ReturnType<typeof prepareFastTier>>;
  invoices: ReturnType<typeof eInvoiceReason>;
  durations: ReturnType<typeof readGroupDurations>;
};

function readCiConfiguration(repository: string): {
  ciScripts: string[];
  actionJobs: ReturnType<typeof actionJobsOf>;
} {
  const read = (path: string): string => readFileSync(join(repository, path), 'utf8');
  const workflow = read(`${workflowsFolder()}/ci.yml`);
  const actions = Object.fromEntries(
    readdirSync(join(repository, '.github/actions')).map((action) => [
      action,
      read(`.github/actions/${action}/action.yml`),
    ]),
  );
  const scripts = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(read('package.json'))).scripts;
  const ciScripts = scriptsCiRuns([workflow, ...Object.values(actions), ...CI_JOB_BODIES.map(read)], scripts);
  return { ciScripts, actionJobs: actionJobsOf(workflow, actions) };
}

/** Prepare one tree for the CI planner. Call the returned planner with the files in each diff. */
export async function prepareRepositoryPlan(
  repository: string,
  groups: readonly TestGroup[],
  paths: readonly string[],
): Promise<(change: RepositoryDiff | undefined, fullRun?: string) => RepositoryPlan> {
  const files = new Set(
    paths.filter((file) => !isDocumentationInput(file) && existsSync(join(repository, file))),
  );
  const { ciScripts, actionJobs } = readCiConfiguration(repository);
  const surfaces = surfaceRoots(repository);
  const graph = sourceImportGraph(
    repository,
    [...files],
    [
      ...groups.flatMap((group) => groupExecutionRoots(group, files)),
      ...[...surfaces.values()].flat(),
      ...[...files].filter((file) =>
        Object.values(RUNTIME_LOADED_SUPPORT).some((folder) => file.startsWith(folder)),
      ),
      ...runnerGraphRoots([...files], ciScripts),
      ...FAST_TIER_GRAPH_ROOTS,
      ...E_INVOICE_GRAPH_ROOTS,
    ],
  );
  const rendered = renderedSurfaceFiles(graph, surfaces);
  const inputs = {
    groups: groups.map((group) => ({
      ...group,
      executionInputs:
        group.kind === 'golden' || group.kind === 'audit' ? groupExecutionInputs(group, graph, files) : [],
      trigger: group.changeTrigger,
      renderedFiles: rendered.get(group.id),
    })),
    actionJobs,
    runnerModules: runnerModules(graph, ciScripts),
    durations: readGroupDurations(repository),
  };
  const browserPlan = prepareCiPlan(inputs);
  const fastTier = prepareFastTier({
    groups,
    graph,
    tailwindScans: await tailwindScan(readFileSync(join(repository, 'app/globals.css'), 'utf8'), repository),
  });
  return (change, fullRun) => {
    const changedFiles = change?.files;
    const rowChanges = change?.rowChanges ?? [];
    const plan = browserPlan({
      changedFiles,
      rowChanges,
      dependencies: change?.dependencies ?? {},
      fullRun,
    });
    const fast = fastTier({
      changedFiles: changedFiles?.filter((file) => !plan.tooling.lintOnly.includes(file)),
      fullReason: plan.fullReason,
      everyGroupOf: plan.tooling.fast,
      rowChanges,
    });
    return {
      plan,
      fast,
      durations: inputs.durations,
      get invoices() {
        return eInvoiceReason({
          graph,
          changedFiles,
          lintOnly: plan.tooling.lintOnly,
          fullReason: plan.fullReason,
          toolingReason: plan.tooling.invoices,
        });
      },
    };
  };
}
