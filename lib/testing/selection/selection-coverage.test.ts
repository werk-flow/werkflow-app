import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { groupExecutionInputs } from '../evidence/group-qualification';
import { sourceImportGraph } from '../evidence/group-evidence';
import { temporaryDirectory } from '../temporary-directory';
import { prepareCiPlan, scriptsCiRuns } from './ci-plan';
import { jobCommandInputs, workflowJobCommands } from './job-command-inputs';
import { fastTierPlan } from './fast-tier';
import { selectionCoverageProblems } from './selection-coverage';
import type { prepareRepositoryPlan } from './repository-plan';
import type { TestGroup } from './test-groups';

const timing = { requireFreshness: false, requireReadiness: false, exclusive: false };
const unitSpec = 'lib/example.test.ts';
const browserSpec = 'tests/audit/example.spec.ts';
const wallClockSpec = 'tests/audit/performance/calendar.spec.ts';
const unit: TestGroup = {
  id: 'unit:all',
  kind: 'unit',
  files: [unitSpec],
  scopes: ['*'],
  isolation: 'process',
  timing,
};
const audit: TestGroup = {
  id: 'audit:example',
  kind: 'audit',
  files: [browserSpec],
  scopes: ['*'],
  isolation: 'group-world',
  timing,
  changeTrigger: 'own-test',
};
const measured: TestGroup = {
  ...audit,
  id: 'audit:unselectable',
  files: [wallClockSpec],
  changeTrigger: 'release-only',
};

function fixturePlan(
  groups: readonly TestGroup[],
  graph: ReadonlyMap<string, readonly string[]> = new Map(),
  files: ReadonlySet<string> = new Set(),
): Awaited<ReturnType<typeof prepareRepositoryPlan>> {
  const durations = { source: 'fixture', defaultSeconds: 1, groups: {}, componentTests: {} };
  const browser = prepareCiPlan({
    groups: groups.map((group) => ({
      ...group,
      trigger: group.changeTrigger,
      ...groupExecutionInputs(group, graph, files),
    })),
    runnerModules: [],
    actionJobs: {},
    durations,
  });
  return Object.assign(
    (diff: { files: readonly string[] } | undefined, fullRun?: string) => ({
      plan: browser({ changedFiles: diff?.files, fullRun, rowChanges: [], dependencies: {} }),
      fast: fastTierPlan({
        groups,
        graph,
        changedFiles: diff?.files,
        lintOnly: [],
        fullRun,
        fullReason: fullRun,
        everyGroupOf: {},
        rowChanges: [],
        tailwindScans: () => false,
        specFiles: () => new Map(),
      }),
      invoices: undefined,
      devices: undefined,
      wholeAreas: undefined,
      durations,
    }),
    { jobInputs: new Set<string>() },
  );
}

test('an unrelated test helper gets scheduled by fallback without earning path coverage', () => {
  const helper = 'lib/testing/unrelated-helper.ts';
  const root = temporaryDirectory('selection-fallback-');
  mkdirSync(join(root, 'tests/audit'), { recursive: true });
  mkdirSync(join(root, 'lib/testing'), { recursive: true });
  writeFileSync(join(root, helper), 'export const unrelated = 1;');
  writeFileSync(join(root, browserSpec), 'await import(path);');
  const paths = [unitSpec, browserSpec, helper];
  const groups = [unit, audit];
  const plan = fixturePlan(groups, sourceImportGraph(root, paths), new Set(paths));
  expect(plan({ files: [helper] }).plan.browser.map(({ id }) => id)).toContain(audit.id);
  expect(plan({ files: [helper] }).plan.pathSelections.has(audit.id)).toBe(false);
  expect(selectionCoverageProblems({ paths, groups, plan, exceptions: [] })).toEqual([
    expect.stringContaining(`No test group covers ${helper} (fallback only)`),
  ]);
});

test('generic tooling cannot cover an orphan CI script', () => {
  const file = 'scripts/ci/orphan.ts';
  const groups = [unit, audit];
  const paths = [unitSpec, browserSpec, file];
  const plan = fixturePlan(groups, new Map(), new Set(paths));
  expect(plan({ files: [file] }).plan.tooling.browser).toBeDefined();
  expect(selectionCoverageProblems({ paths, groups, plan, exceptions: [] })).toEqual([
    expect.stringContaining(`No test group covers ${file} (tooling rule only)`),
  ]);
});

test('the inventory checks code at the root and in product and operator directories', () => {
  const paths = [
    unitSpec,
    'orphan.ts',
    'hooks/orphan.ts',
    'eslint-rules/orphan.mjs',
    '.github/scripts/orphan.sh',
    '.github/actions/example/orphan.sh',
    '.github/vercel/orphan.sh',
    '.claude/hooks/orphan.ts',
    'docs/README.md',
  ];
  const groups = [unit];
  const plan = fixturePlan(groups);
  const problems = selectionCoverageProblems({ paths, groups, plan, exceptions: [] });
  expect(problems).toHaveLength(7);
  for (const path of paths.slice(1, 8)) expect(problems).toContainEqual(expect.stringContaining(path));
});

test('an exception must reach its declared full-run route', () => {
  const paths = [unitSpec, wallClockSpec];
  const exceptions: NonNullable<Parameters<typeof selectionCoverageProblems>[0]['exceptions']> = [
    {
      kind: 'group',
      id: measured.id,
      route: 'full',
      reason: 'Measures wall clock.',
    },
  ];
  const groups = [unit, measured];
  expect(
    selectionCoverageProblems({
      paths,
      groups,
      plan: fixturePlan(groups, new Map(), new Set(paths)),
      exceptions,
    }),
  ).toEqual([]);
  const dropped: TestGroup[] = [unit, { ...measured, kind: 'canary' }];
  expect(
    selectionCoverageProblems({ paths, groups: dropped, plan: fixturePlan(dropped), exceptions }),
  ).toContainEqual(expect.stringContaining(`${measured.id} is absent from its full plan`));
});

test('a workflow mention affects scheduling without proving that the job executes the script', () => {
  const orphan = 'scripts/orphan.ts';
  const real = 'scripts/real.ts';
  const commands = [
    `echo ${orphan}`,
    `echo note # ; bun ${orphan}`,
    `echo "note\nbun ${orphan}\n"`,
    `cat <<EOF\nbun ${orphan}\nEOF`,
    `bun ${real}`,
    'bash scripts/one.sh',
    './scripts/two.sh',
    'node scripts/three.mjs',
  ];
  const workflow = JSON.stringify({
    env: { UNUSED: `bash ${orphan}` },
    jobs: { checks: { steps: commands.map((run) => ({ run })) } },
  });
  const jobInputs = new Set(jobCommandInputs(workflowJobCommands(workflow), {}));
  expect(scriptsCiRuns(commands, {})).toContain(orphan);
  expect([...jobInputs]).toEqual([real, 'scripts/one.sh', 'scripts/two.sh', 'scripts/three.mjs']);
  const groups = [unit];
  const plan = Object.assign(fixturePlan(groups), { jobInputs });
  expect(
    selectionCoverageProblems({ paths: [unitSpec, orphan, real], groups, plan, exceptions: [] }),
  ).toEqual([expect.stringContaining(`No test group covers ${orphan}`)]);
});

test('a verified job input makes a script exception stale', () => {
  const file = 'scripts/covered.ts';
  const groups = [unit];
  const plan = Object.assign(fixturePlan(groups), { jobInputs: new Set([file]) });
  expect(
    selectionCoverageProblems({
      paths: [unitSpec, file],
      groups,
      plan,
      exceptions: [{ kind: 'script', id: file, reason: 'Previously manual.', owner: 'CI maintainer' }],
    }),
  ).toEqual([expect.stringContaining(`Stale exception for ${file}`)]);
});
