import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from '../../zod';
import { CHECK_APP_CONFIG } from '../ci/check-app';
import { workflowsFolder } from '../ci-workflow';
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
import { E_INVOICE_GRAPH_ROOTS, eInvoiceReason } from './e-invoice-selection';
import { FAST_TIER_GRAPH_ROOTS, prepareFastTier, tailwindScan } from './fast-tier';
import { GROUP_DURATIONS_FILE, readGroupDurations } from './group-durations';
import { RUNTIME_LOADED_SUPPORT } from './group-selection';
import { renderedSurfaceFiles, surfaceRoots } from './surface-closure';
import { testExecutionPaths } from './test-execution-paths';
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

const yamlCommands = z.object({
  run: z.string().optional(),
  env: z.record(z.string(), z.unknown()).optional(),
  steps: z.array(z.unknown()).optional(),
  jobs: z.record(z.string(), z.unknown()).optional(),
  runs: z.unknown().optional(),
});

function shellCommandsFromYaml(text: string): string[] {
  const commands: string[] = [];
  function visit(value: unknown): void {
    const node = yamlCommands.parse(value);
    if (node.run !== undefined)
      commands.push(
        node.run
          .split('\n')
          .filter((line) => !/^\s*#/.test(line))
          .join('\n'),
      );
    for (const env of Object.values(node.env ?? {}))
      if (typeof env === 'string' && /^(?:bash|sh) /.test(env)) commands.push(env);
    (node.steps ?? []).forEach(visit);
    Object.values(node.jobs ?? {}).forEach(visit);
    if (node.runs !== undefined) visit(node.runs);
  }
  visit(Bun.YAML.parse(text));
  return commands;
}

function readCiConfiguration(repository: string): {
  ciScripts: string[];
  actionJobs: ReturnType<typeof actionJobsOf>;
  workflowScripts: string[];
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
  const workflows = workflowsFolder();
  const workflowCommands = [
    ...Object.values(actions),
    ...readdirSync(join(repository, workflows))
      .filter((file) => file.endsWith('.yml'))
      .map((file) => read(`${workflows}/${file}`)),
  ].flatMap(shellCommandsFromYaml);
  const jobBodyCommands = CI_JOB_BODIES.map(read).map((text) =>
    text
      .split('\n')
      .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line))
      .join('\n'),
  );
  const workflowScripts = [
    ...scriptsCiRuns([...workflowCommands, ...jobBodyCommands], scripts),
    ...workflowCommands.flatMap((command) =>
      [...command.matchAll(/\b(?:bash|sh|source)\s+["']?(\.github\/scripts\/[\w.-]+\.sh)\b/g)].flatMap(
        ([, path]) => (path === undefined ? [] : [path]),
      ),
    ),
  ];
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
    // Configuration read by the Next build, local stack, Check publisher and CI Plan.
    'postcss.config.mjs',
    'supabase/config.toml',
    CHECK_APP_CONFIG,
    GROUP_DURATIONS_FILE,
    // These are sourced by the GitHub release and health jobs' shell entry points.
    '.github/scripts/curl-headers.sh',
    '.github/scripts/vercel-api.sh',
  ];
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
      ...FAST_TIER_GRAPH_ROOTS,
      ...E_INVOICE_GRAPH_ROOTS,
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
    durations: readGroupDurations(repository),
  };
  const browserPlan = prepareCiPlan(inputs);
  const fastTier = prepareFastTier({
    groups,
    graph,
    subprocessInputs,
    tailwindScans: await tailwindScan(readFileSync(join(repository, 'app/globals.css'), 'utf8'), repository),
  });
  return Object.assign(repositoryDiffPlanner(browserPlan, fastTier, graph, inputs.durations), {
    jobInputs: jobExecutionInputs(graph, [
      ...workflowScripts,
      ...FAST_TIER_GRAPH_ROOTS,
      ...E_INVOICE_GRAPH_ROOTS,
      ...declaredJobInputs(groups, files),
    ]),
  });
}

function repositoryDiffPlanner(
  browserPlan: ReturnType<typeof prepareCiPlan>,
  fastTier: ReturnType<typeof prepareFastTier>,
  graph: ReadonlyMap<string, readonly string[]>,
  durations: ReturnType<typeof readGroupDurations>,
): (change: RepositoryDiff | undefined, fullRun?: string) => RepositoryPlan {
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
    };
  };
}
