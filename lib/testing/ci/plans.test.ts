// The whole path from a diff to a run's jobs: the planner (lib/testing/selection), then the DAG
// (run-plan.ts). A pull request runs the fast tier, the queue its browser groups once, the landing
// nothing, and a full run every registered test group in the job of its kind.
// check:changed scans tests/{ui-contracts,golden}/**/*.spec.ts {lib,packages}/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  type CiGroup,
  ciPlan,
  componentShards,
  MAX_SHARDS,
  plannerOutputs,
  runnerModules,
} from '../selection/ci-plan';
import { deviceReason } from '../selection/device-selection';
import { E_INVOICE_STEP, eInvoiceReason } from '../selection/e-invoice-selection';
import { browserPlannedFiles, fastTierPlan } from '../selection/fast-tier';
import type { GroupDurations } from '../selection/group-durations';
import { getTestGroups, type TestGroup } from '../selection/test-groups';
import { ANDROID_STEP, CI_DAG, CI_JOBS, type CiEvent, type CiJob } from './dag';
import type { RunPlan } from './results';
import { isStep, jobShards, plannedGroups, planRun } from './run-plan';

const repositoryRoot = resolve(import.meta.dir, '../../..');

/** The job that runs each kind of test group; a new kind fails the type check until it has one. */
const KIND_JOBS: Readonly<Record<TestGroup['kind'], CiJob | undefined>> = {
  static: 'fast',
  unit: 'fast',
  sql: 'sql',
  ui: 'components',
  golden: 'browser',
  audit: 'browser',
  // The cloud canary needs this machine's staging credentials.
  canary: undefined,
};
const jobOf = ({ id, kind }: Pick<TestGroup, 'id' | 'kind'>): CiJob | undefined =>
  id === 'static:lint' ? 'lint' : KIND_JOBS[kind];

/** A planner group that keeps its registry kind. */
type PlannedGroup = CiGroup & { kind: TestGroup['kind'] };

const group = (
  id: string,
  kind: TestGroup['kind'],
  file: string,
  trigger?: CiGroup['trigger'],
): PlannedGroup => ({ id, kind, files: [file], scopes: ['*'], executionInputs: [file], trigger });

/** One group or more of every kind, browser groups of every shard kind among them. */
const GROUPS: readonly PlannedGroup[] = [
  group('static:lint', 'static', 'eslint.config.mjs'),
  group('static:typecheck', 'static', 'tsconfig.json'),
  group('static:docs', 'static', 'scripts/check-docs.ts'),
  group('static:coverage', 'static', 'scripts/check-test-coverage.ts'),
  group('static:dependencies', 'static', 'scripts/check-dependency-security.ts'),
  group('unit:all', 'unit', 'lib/jobs/status.test.ts'),
  group('sql:grants', 'sql', 'supabase/tests/grants.sql'),
  group('ui:contracts:work', 'ui', 'tests/ui-contracts/work.spec.ts'),
  group('golden:gg-00', 'golden', 'tests/golden/gg-00.spec.ts', 'critical'),
  group('golden:p1-04', 'golden', 'tests/golden/p1-04.spec.ts', 'own-test'),
  group('audit:lab:calendar', 'audit', 'tests/audit/lab/calendar.spec.ts', 'product'),
  group('audit:layout:work', 'audit', 'tests/audit/layout/work.spec.ts', 'scope'),
  group('audit:visual', 'audit', 'tests/audit/visual/references.spec.ts', 'release-only'),
  group('audit:performance:calendar', 'audit', 'tests/audit/performance/calendar.spec.ts', 'release-only'),
  group('canary:providers', 'canary', 'tests/canary/canary.spec.ts'),
];
const GRAPH = new Map<string, string[]>([
  ['tests/ui-contracts/work.spec.ts', ['components/work/card.tsx']],
  ['tests/golden/gg-00.spec.ts', ['components/work/card.tsx']],
  ['components/work/card.tsx', ['lib/jobs/status.ts']],
  ['scripts/verify.ts', ['lib/testing/selection/group-selection.ts']],
]);
const DURATIONS: GroupDurations = { source: 'test', defaultSeconds: 300, groups: {}, componentTests: {} };

/** The plan of one run, as scripts/ci-plan.ts and scripts/ci/job.ts plan would make it. */
function planOf(input: {
  event: CiEvent;
  changedFiles?: readonly string[];
  fullRun?: string;
  passedTree?: string;
  groups?: readonly PlannedGroup[];
}): RunPlan {
  const { fullRun, groups = GROUPS, changedFiles = [] } = input;
  const tailwindScans = (file: string): boolean => file.endsWith('.tsx');
  const browser = ciPlan({
    groups,
    changedFiles: browserPlannedFiles(changedFiles, tailwindScans),
    fullRun,
    runnerModules: runnerModules(GRAPH, []),
    rowChanges: [],
    dependencies: {},
    actionJobs: {},
    durations: DURATIONS,
  });
  const fast = fastTierPlan({
    groups,
    graph: GRAPH,
    changedFiles,
    lintOnly: browser.tooling.lintOnly,
    fullRun,
    fullReason: browser.fullReason,
    everyGroupOf: browser.tooling.fast,
    rowChanges: [],
    tailwindScans,
    specFiles: () => new Map(),
  });
  const invoices = eInvoiceReason({
    graph: GRAPH,
    changedFiles,
    lintOnly: browser.tooling.lintOnly,
    fullReason: browser.fullReason,
    toolingReason: browser.tooling.invoices,
  });
  const devices = deviceReason({ graph: GRAPH, changedFiles, dependency: undefined, actionJobs: {} });
  const outputs = plannerOutputs({
    groups,
    plan: browser,
    fast,
    selectedInvoices: invoices ? E_INVOICE_STEP : '',
    selectedDevices: devices ? ANDROID_STEP : '',
    componentShards: componentShards(fast.components, DURATIONS),
    componentSpecs: {},
  });
  return planRun({ event: input.event, outputs, passedTree: input.passedTree });
}

/** Every verification group the run's jobs hold, as `job:group`, without the steps beside them. */
const workOf = (plan: RunPlan): string[] =>
  plan.jobs
    .flatMap((job) =>
      (jobShards(job, plan) ?? [undefined])
        .flatMap((shard) => plannedGroups(job, plan.outputs, shard?.groups))
        .filter((id) => !isStep(id))
        .map((id) => `${job}:${id}`),
    )
    .toSorted();

const DOCS = ['docs/technical/testing.md'];
const CODE = ['components/work/card.tsx', 'lib/jobs/status.ts', 'supabase/migrations/20261122000000_x.sql'];
const TOOLING = ['scripts/ci/job.ts'];
const LANDING = [
  ...DOCS,
  ...CODE,
  ...TOOLING,
  'app/(app)/auftraege/page.tsx',
  'apps/mobile/src/app/index.tsx',
];

const RUNS = {
  docs: { event: 'pr', plan: planOf({ event: 'pr', changedFiles: DOCS }) },
  code: { event: 'pr', plan: planOf({ event: 'pr', changedFiles: CODE }) },
  tooling: { event: 'pr', plan: planOf({ event: 'pr', changedFiles: TOOLING }) },
  queue: { event: 'integration', plan: planOf({ event: 'integration', changedFiles: LANDING }) },
  push: { event: 'main', plan: planOf({ event: 'main', changedFiles: LANDING }) },
  landed: {
    event: 'main',
    plan: planOf({ event: 'main', changedFiles: LANDING, passedTree: 'https://ci.example/runs/1' }),
  },
  full: { event: 'full', plan: planOf({ event: 'full', fullRun: 'Full run on main' }) },
} as const satisfies Record<string, { event: CiEvent; plan: RunPlan }>;

test('a pull request runs the fast tier, the queue the browser groups once, the landing nothing', () => {
  expect(RUNS.docs.plan.jobs).toEqual(['plan', 'fast', 'check']);
  // Text beside code, under a folder whose code selects browser groups, plans like any other text.
  for (const file of ['packages/contracts/README.md', 'supabase/README.md', 'README.mdx'])
    for (const event of ['pr', 'integration'] as const)
      expect(planOf({ event, changedFiles: [file] }).jobs, file).toEqual(['plan', 'fast', 'check']);
  expect(RUNS.code.plan.jobs).toEqual(['plan', 'lint', 'fast', 'build', 'sql', 'check']);
  expect(RUNS.tooling.plan.jobs).toEqual(['plan', 'lint', 'fast', 'build', 'sql', 'invoices', 'check']);
  for (const { plan } of [RUNS.docs, RUNS.code, RUNS.tooling]) expect(plan.shards).toEqual([]);
  expect(RUNS.queue.plan.shards.length).toBeGreaterThan(0);
  expect(RUNS.queue.plan.jobs).toEqual([...CI_JOBS]);
  // A push without a passed queue run tests what the queue would have.
  expect(workOf(RUNS.push.plan)).toEqual(workOf(RUNS.queue.plan));
  expect(RUNS.landed.plan.jobs).toEqual(['plan', 'check']);
  // The release waits for the full run, so Android stays out of it.
  expect(RUNS.full.plan.jobs).toEqual(CI_JOBS.filter((job) => job !== 'android'));
});

test('every plan is well formed: its event runs each job, each other job says why not, shards count from 1', () => {
  for (const [name, { event, plan }] of Object.entries(RUNS)) {
    for (const job of plan.jobs) {
      expect(CI_DAG[job].events, `${name}: ${job}`).toContain(event);
      for (const need of CI_DAG[job].needs)
        expect(CI_JOBS.indexOf(need), `${name}: ${job} needs ${need}`).toBeLessThan(CI_JOBS.indexOf(job));
    }
    for (const job of CI_JOBS)
      expect(plan.jobs.includes(job), `${name}: ${job} runs or says why not`).toBe(
        plan.skips[job] === undefined,
      );
    // A component area takes at most one job of its own (ci-plan.ts `componentShards`).
    const areas = (plan.outputs.selected_components ?? '').split(',').filter(Boolean).length;
    for (const [job, most] of [
      ['browser', MAX_SHARDS],
      ['components', areas],
    ] as const) {
      const shards = jobShards(job, plan) ?? [];
      expect(shards.length, `${name}: ${job}`).toBeLessThanOrEqual(most);
      expect(
        shards.map(({ shard }) => shard),
        `${name}: ${job}`,
      ).toEqual(shards.map((_, index) => index + 1));
    }
  }
});

test('a full run holds every registered test group in the job of its kind, and nothing else', () => {
  const registered: readonly PlannedGroup[] = getTestGroups(repositoryRoot).map((entry) => ({
    id: entry.id,
    kind: entry.kind,
    files: entry.files,
    scopes: entry.scopes,
    executionInputs: entry.files,
    trigger: entry.changeTrigger,
  }));
  for (const groups of [GROUPS, registered]) {
    const expected = groups.flatMap((entry) => {
      const job = jobOf(entry);
      return job ? [`${job}:${entry.id}`] : [];
    });
    expect(expected.length).toBeGreaterThan(0);
    expect(workOf(planOf({ event: 'full', fullRun: 'Full run on main', groups }))).toEqual(
      expected.toSorted(),
    );
  }
});
