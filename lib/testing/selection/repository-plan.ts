import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from '../../zod';
import { WORKFLOWS_FOLDER } from '../ci-workflow';
import { isDocumentationInput, sourceImportGraph } from '../evidence/group-evidence';
import { groupExecutionInputs, groupExecutionRoots } from '../evidence/group-qualification';
import {
  actionJobsOf,
  CI_JOB_BODIES,
  prepareCiPlan,
  jobExecutionInputs,
  runnerGraphRoots,
  runnerModules,
  scriptsCiRuns,
} from './ci-plan';
import type { DependencyChange } from './dependency-change';
import { deviceGraphRoots, deviceReason } from './device-selection';
import { E_INVOICE_GRAPH_ROOTS, eInvoiceReason } from './e-invoice-selection';
import { wholeAreasReason } from './component-specs';
import { readSpecFiles } from './contract-inputs';
import { browserPlannedFiles, fastTierGraphRoots, prepareFastTier, tailwindScan } from './fast-tier';
import {
  declaredComponentTests,
  GROUP_DURATIONS_FILE,
  readGroupDurations,
  withTestGrowth,
} from './group-durations';
import { RUNTIME_LOADED_SUPPORT } from './group-selection';
import { renderedSurfaceFiles, surfaceRoots } from './surface-closure';
import { jobCommandInputs, workflowJobCommands } from './job-command-inputs';
import { testExecutionPaths } from './test-execution-paths';
import type { TestGroup } from './test-groups';

type RepositoryDiff = {
  files: readonly string[];
  rowChanges?: readonly string[];
  dependencies?: Readonly<Record<string, DependencyChange>>;
  /** Why bun.lock changes what the phone app installs (scripts/ci/selection.ts), or undefined. */
  phoneDependency?: string | undefined;
};

type RepositoryPlan = {
  plan: ReturnType<ReturnType<typeof prepareCiPlan>>;
  fast: ReturnType<ReturnType<typeof prepareFastTier>>;
  invoices: ReturnType<typeof eInvoiceReason>;
  devices: ReturnType<typeof deviceReason>;
  /** Why the selected component areas run whole (component-specs.ts), or undefined. */
  wholeAreas: string | undefined;
  durations: ReturnType<typeof readGroupDurations>;
};

function readCiConfiguration(repository: string): {
  ciScripts: string[];
  actionJobs: ReturnType<typeof actionJobsOf>;
  workflowScripts: string[];
} {
  const read = (path: string): string => readFileSync(join(repository, path), 'utf8');
  const workflow = read(`${WORKFLOWS_FOLDER}/ci.yml`);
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
  const workflows = WORKFLOWS_FOLDER;
  const workflowCommands = [
    ...Object.values(actions),
    ...readdirSync(join(repository, workflows))
      .filter((file) => file.endsWith('.yml'))
      .map((file) => read(`${workflows}/${file}`)),
  ].flatMap(workflowJobCommands);
  // The prepare job invokes these package commands through process.execPath and argument arrays.
  const workflowScripts = jobCommandInputs(
    [...workflowCommands, 'bun install', 'bun run env:local'],
    scripts,
  );
  return { ciScripts, actionJobs: actionJobsOf(workflow, actions), workflowScripts };
}

function unitSubprocessInputs(
  repository: string,
  groups: readonly TestGroup[],
  files: ReadonlySet<string>,
): string[] {
  const inputs = new Set<string>();
  for (const group of groups) {
    if (group.kind !== 'unit') continue;
    for (const file of group.files) {
      if (!files.has(file)) continue;
      const text = readFileSync(join(repository, file), 'utf8');
      if (!text.includes('fixtures') && !text.includes('file-lock-worker.ts')) continue;
      for (const path of testExecutionPaths(file, text))
        if (
          files.has(path) &&
          /^(?:lib\/testing\/fixtures\/|lib\/testing\/runner\/file-lock-worker\.ts$)/.test(path)
        )
          inputs.add(path);
    }
  }
  if (
    groups.some(
      (group) => group.kind === 'unit' && group.files.includes('lib/conventions/property-tests.test.ts'),
    )
  )
    for (const file of files)
      if (/^lib\/testing\/property-test-areas\/[^/]+\.json$/.test(file)) inputs.add(file);
  return [...inputs];
}

function declaredJobInputs(groups: readonly TestGroup[], files: ReadonlySet<string>): string[] {
  return [
    ...groups.filter((group) => group.kind === 'static').flatMap((group) => group.files),
    ...groups.flatMap((group) =>
      groupExecutionRoots(group, files).filter((file) => file.startsWith('playwright.')),
    ),
    // Configuration read by the Next build, local stack and CI Plan.
    'postcss.config.mjs',
    'supabase/config.toml',
    GROUP_DURATIONS_FILE,
    // The GitHub release, full-run and health jobs' shell entry points read these.
    '.github/scripts/curl-headers.sh',
    '.github/scripts/vercel-api.sh',
  ];
}

/** Reads what the contract specs of one tree load, once for every diff that deletes nothing. */
function specFilesOf(
  repository: string,
  files: ReadonlySet<string>,
): Parameters<typeof prepareFastTier>[0]['specFiles'] {
  let present: ReturnType<typeof readSpecFiles> | undefined;
  return (changed) => {
    const deleted = changed.filter((file) => !files.has(file));
    try {
      return deleted.length
        ? readSpecFiles(repository, [...files], deleted)
        : (present ??= readSpecFiles(repository, [...files]));
    } catch (error) {
      // -- Undefined selects every component area and runs it whole, so an unreadable spec omits none.
      console.warn(
        `[ci-plan] The files the contract specs load could not be read: ${JSON.stringify(error instanceof Error ? error.message : String(error))}`,
      );
      return undefined;
    }
  };
}

/** Prepare one tree for the CI planner. Call the returned planner with the files in each diff. */
export async function prepareRepositoryPlan(
  repository: string,
  groups: readonly TestGroup[],
  paths: readonly string[],
): Promise<
  ((change: RepositoryDiff | undefined, fullRun?: string) => RepositoryPlan) & {
    jobInputs: ReadonlySet<string>;
  }
> {
  const files = new Set(
    paths.filter((file) => !isDocumentationInput(file) && existsSync(join(repository, file))),
  );
  const { ciScripts, actionJobs, workflowScripts } = readCiConfiguration(repository);
  const surfaces = surfaceRoots(repository);
  const subprocessInputs = unitSubprocessInputs(repository, groups, files);
  const graph = sourceImportGraph(
    repository,
    [...files],
    [
      ...subprocessInputs,
      ...groups.flatMap((group) => groupExecutionRoots(group, files)),
      ...[...surfaces.values()].flat(),
      ...[...files].filter((file) =>
        Object.values(RUNTIME_LOADED_SUPPORT).some((folder) => file.startsWith(folder)),
      ),
      ...runnerGraphRoots([...files], [...ciScripts, ...workflowScripts, ...CI_JOB_BODIES]),
      ...fastTierGraphRoots(files),
      ...E_INVOICE_GRAPH_ROOTS,
      ...deviceGraphRoots([...files]),
    ],
  );
  const rendered = renderedSurfaceFiles(graph, surfaces);
  const inputs = {
    groups: groups.map((group) => ({
      ...group,
      ...(group.kind === 'golden' || group.kind === 'audit'
        ? groupExecutionInputs(group, graph, files)
        : { executionInputs: [] }),
      trigger: group.changeTrigger,
      renderedFiles: rendered.get(group.id),
    })),
    actionJobs,
    runnerModules: runnerModules(graph, ciScripts),
    durations: withTestGrowth(readGroupDurations(repository), declaredComponentTests(repository, groups)),
  };
  const browserPlan = prepareCiPlan(inputs);
  const tailwindScans = await tailwindScan(
    readFileSync(join(repository, 'app/globals.css'), 'utf8'),
    repository,
  );
  const fastTier = prepareFastTier({
    groups,
    graph,
    subprocessInputs,
    tailwindScans,
    specFiles: specFilesOf(repository, files),
  });
  const jobRoots = runnerGraphRoots(
    [],
    [
      ...CI_JOB_BODIES,
      ...workflowScripts,
      ...fastTierGraphRoots(files),
      ...E_INVOICE_GRAPH_ROOTS,
      ...declaredJobInputs(groups, files),
    ],
  );
  return Object.assign(
    repositoryDiffPlanner(browserPlan, fastTier, tailwindScans, graph, inputs.durations, actionJobs),
    {
      jobInputs: jobExecutionInputs(sourceImportGraph(repository, [...files], jobRoots, 'runtime'), jobRoots),
    },
  );
}

function repositoryDiffPlanner(
  browserPlan: ReturnType<typeof prepareCiPlan>,
  fastTier: ReturnType<typeof prepareFastTier>,
  tailwindScans: Awaited<ReturnType<typeof tailwindScan>>,
  graph: ReadonlyMap<string, readonly string[]>,
  durations: ReturnType<typeof readGroupDurations>,
  actionJobs: ReturnType<typeof actionJobsOf>,
): (change: RepositoryDiff | undefined, fullRun?: string) => RepositoryPlan {
  return (change, fullRun) => {
    const changedFiles = change?.files;
    const rowChanges = change?.rowChanges ?? [];
    const plan = browserPlan({
      changedFiles: browserPlannedFiles(changedFiles, tailwindScans),
      rowChanges,
      dependencies: change?.dependencies ?? {},
      fullRun,
    });
    const fast = fastTier({
      changedFiles,
      lintOnly: plan.tooling.lintOnly,
      fullRun,
      fullReason: plan.fullReason,
      everyGroupOf: plan.tooling.fast,
      rowChanges,
    });
    return {
      plan,
      fast,
      durations,
      get invoices() {
        return eInvoiceReason({
          graph,
          changedFiles,
          lintOnly: plan.tooling.lintOnly,
          fullReason: plan.fullReason,
          toolingReason: plan.tooling.invoices,
        });
      },
      get devices() {
        return deviceReason({
          graph,
          changedFiles,
          dependency: change?.phoneDependency,
          actionJobs,
        });
      },
      get wholeAreas() {
        return (
          fast.wholeAreas ??
          wholeAreasReason({
            graph,
            changedFiles,
            lintOnly: plan.tooling.lintOnly,
            fullReason: plan.fullReason,
            toolingReason: plan.tooling.fast.ui,
          })
        );
      },
    };
  };
}
