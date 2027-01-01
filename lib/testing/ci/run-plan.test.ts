// Which jobs a run executes: the fast tier for a PR, browser shards once in the integration run,
// nothing for a push whose tree already passed (lib/testing/ci/run-plan.ts).
import { expect, test } from 'bun:test';
import { ANDROID_SHARDS, type CiEvent } from './dag';
import { jobShards, plannedGroups, plannedSpecs, planRun } from './run-plan';

const SHARDS = [
  { shard: 1, groups: 'audit:visual:one,audit:visual:two' },
  { shard: 2, groups: 'golden:p1-01,audit:lab:calendar' },
];
const COMPONENT_SHARDS = [
  { shard: 1, groups: 'ui:contracts:work' },
  { shard: 2, groups: 'ui:contracts:reports,ui:contracts:shell' },
];
const OUTPUTS = {
  browser: 'true',
  full: 'false',
  full_reason: '',
  shards: JSON.stringify(SHARDS),
  static: 'static:typecheck,static:docs,static:coverage',
  sql: 'sql:grants,sql:history,sql:triggers',
  selected_lint: 'static:lint',
  selected_static: 'static:typecheck,static:docs',
  selected_unit: 'unit:all',
  selected_sql: 'sql:grants,sql:history',
  selected_components: 'ui:contracts:work,ui:contracts:reports,ui:contracts:shell',
  component_shards: JSON.stringify(COMPONENT_SHARDS),
  selected_invoices: '',
  selected_devices: '',
  text_only: 'false',
};
const plan = (event: CiEvent, options: { outputs?: Record<string, string>; passedTree?: string } = {}) =>
  planRun({ event, outputs: options.outputs ?? OUTPUTS, passedTree: options.passedTree });

test("a pull request's run plans no browser shard, and says why", () => {
  const pr = plan('pr');
  expect(pr.jobs).toEqual(['plan', 'lint', 'fast', 'build', 'sql', 'check']);
  expect(pr.shards).toEqual([]);
  expect(pr.outputs).toMatchObject({ browser: 'false', shards: '[]' });
  expect(pr.skips.browser).toContain('owner decision D1');
});

test('a PR defers component contracts to integration without changing the selected areas', () => {
  const pr = plan('pr');
  const integration = plan('integration');
  expect({
    prJobs: pr.jobs,
    prShards: jobShards('components', pr),
    deferred: pr.skips.components?.includes('before merge'),
    integrationRunsComponents: integration.jobs.includes('components'),
    integrationShards: jobShards('components', integration),
  }).toEqual({
    prJobs: ['plan', 'lint', 'fast', 'build', 'sql', 'check'],
    prShards: [],
    deferred: true,
    integrationRunsComponents: true,
    integrationShards: COMPONENT_SHARDS,
  });
});

test('an area runs the specs the plan names, and whole without an entry or without the output', () => {
  const specs = { 'ui:contracts:work': ['tests/ui-contracts/work-board.spec.ts'] };
  const narrowed = plan('integration', { outputs: { ...OUTPUTS, component_specs: JSON.stringify(specs) } });
  expect(plannedSpecs(narrowed.outputs)).toEqual(specs);
  expect(plannedSpecs(plan('integration').outputs)).toEqual({});
});

test('a plan that names specs of an area it does not select, or something that is no spec, plans nothing', () => {
  for (const specs of [
    { 'ui:contracts:sales': ['tests/ui-contracts/work-board.spec.ts'] },
    { 'ui:contracts:work': [] },
    { 'ui:contracts:work': ['tests/golden/p1-01.spec.ts'] },
    { 'ui:contracts:work': ['tests/ui-contracts/work-board.spec.ts', 'tests/ui-contracts/offers.spec.ts'] },
    { 'ui:contracts:work': ['tests/ui-contracts/a.spec.ts,tests/ui-contracts/b.spec.ts'] },
  ])
    expect(
      () => plan('integration', { outputs: { ...OUTPUTS, component_specs: JSON.stringify(specs) } }),
      JSON.stringify(specs),
    ).toThrow();
});

test('the integration, main and full runs run the selected shards', () => {
  for (const event of ['integration', 'main', 'full'] as const) {
    const run = plan(event);
    expect(run.jobs).toEqual(['plan', 'lint', 'fast', 'build', 'sql', 'components', 'browser', 'check']);
    expect(run.shards).toEqual(SHARDS);
  }
});

test('an empty browser selection skips the shards with the reason', () => {
  const empty = plan('integration', { outputs: { ...OUTPUTS, browser: 'false', shards: '[]' } });
  expect(empty.jobs).not.toContain('browser');
  expect(empty.skips.browser).toBe('The plan selects no browser group.');
});

test('a push to main whose tree an integration run passed runs no job and cites that run', () => {
  const pushed = plan('main', { passedTree: 'https://ci.example/runs/7' });
  expect(pushed.jobs).toEqual(['plan', 'check']);
  // Every planner key stays, empty, so a reader of the outputs finds each one.
  expect(Object.keys(pushed.outputs).sort()).toEqual([
    'browser',
    'component_shards',
    'full',
    'full_reason',
    'selected_components',
    'selected_devices',
    'selected_invoices',
    'selected_lint',
    'selected_sql',
    'selected_static',
    'selected_unit',
    'shards',
    'sql',
    'static',
    'text_only',
  ]);
  for (const job of ['lint', 'fast', 'build', 'sql', 'components', 'invoices', 'android', 'browser'] as const)
    expect(pushed.skips[job]).toBe('The integration run https://ci.example/runs/7 passed this exact tree.');
  // An empty run URL names no run: the push runs its jobs.
  expect(plan('main', { passedTree: '' }).jobs).toContain('fast');
  // Only a push reuses a whole run: a queue run of the same tree still runs.
  expect(plan('integration', { passedTree: 'https://ci.example/runs/7' }).jobs).toContain('browser');
});

test('a planner answer without a required key plans nothing, so no gate goes missing as an empty selection', () => {
  for (const key of [
    'static',
    'sql',
    'shards',
    'selected_lint',
    'selected_static',
    'selected_unit',
    'selected_sql',
    'selected_components',
    'component_shards',
    'selected_invoices',
    'selected_devices',
    'text_only',
  ] as const) {
    const partial = Object.fromEntries(Object.entries(OUTPUTS).filter(([name]) => name !== key));
    expect(() => plan('integration', { outputs: partial })).toThrow(`The planner gave no ${key}`);
    // A passed queue run stands for a readable plan only.
    expect(() => plan('main', { outputs: partial, passedTree: 'https://ci.example/runs/7' })).toThrow(
      `The planner gave no ${key}`,
    );
  }
});

test('shards that do not hold each selected group exactly once, under unique numbers, plan nothing', () => {
  const broken: [string, Record<string, string>][] = [
    ['selected components without a shard', { component_shards: '[]' }],
    ['a selected component in no shard', { component_shards: JSON.stringify(COMPONENT_SHARDS.slice(0, 1)) }],
    [
      'a component group in two shards',
      {
        component_shards: JSON.stringify([...COMPONENT_SHARDS, { shard: 3, groups: 'ui:contracts:work' }]),
      },
    ],
    [
      'a component shard number twice',
      { component_shards: JSON.stringify(COMPONENT_SHARDS.map((entry) => ({ ...entry, shard: 1 }))) },
    ],
    ['a component shard of no selected group', { selected_components: 'ui:contracts:work' }],
    [
      'a component shard numbered 0',
      { component_shards: JSON.stringify([{ ...COMPONENT_SHARDS[0], shard: 0 }, COMPONENT_SHARDS[1]]) },
    ],
    [
      'a component shard of no group',
      { component_shards: JSON.stringify([...COMPONENT_SHARDS, { shard: 3, groups: '' }]) },
    ],
    ['a browser selection without a shard', { shards: '[]' }],
    ['browser shards without a browser selection', { browser: 'false' }],
    [
      'a browser group in two shards',
      { shards: JSON.stringify([...SHARDS, { shard: 3, groups: 'golden:p1-01' }]) },
    ],
    ['a browser shard numbered 1.5', { shards: JSON.stringify([{ ...SHARDS[0], shard: 1.5 }, SHARDS[1]]) }],
    ['a browser shard of no group', { shards: JSON.stringify([...SHARDS, { shard: 3, groups: '' }]) }],
    [
      'a browser shard number twice',
      { shards: JSON.stringify(SHARDS.map((entry) => ({ ...entry, shard: 2 }))) },
    ],
  ];
  for (const [name, changed] of broken) {
    let refused = false;
    try {
      plan('pr', { outputs: { ...OUTPUTS, ...changed } });
    } catch {
      refused = true;
    }
    expect([name, refused]).toEqual([name, true]);
  }
});

test("Lint runs alone, and Fast exactly the plan's selected static gates and unit groups, and Build the build", () => {
  expect(plannedGroups('lint', OUTPUTS)).toEqual(['static:lint']);
  expect(plannedGroups('fast', OUTPUTS)).toEqual(['static:typecheck', 'static:docs', 'unit:all']);
  expect(plannedGroups('build', OUTPUTS)).toEqual(['step:build']);
});

test("SQL runs the selected SQL groups and its steps, and an empty selection skips it with the plan's reason", () => {
  expect(plannedGroups('sql', OUTPUTS)).toEqual([
    'sql:grants',
    'sql:history',
    'step:types',
    'step:advisors',
    'step:seed',
  ]);
  const none = plan('pr', { outputs: { ...OUTPUTS, selected_sql: '' } });
  expect(none.jobs).toEqual(['plan', 'lint', 'fast', 'build', 'check']);
  expect(none.skips.sql).toContain('selects no SQL group');
});

test('Components runs one job per component shard of the plan, and an empty selection skips it with the reason', () => {
  const run = plan('integration');
  expect(run.jobs).toContain('components');
  expect(jobShards('components', run)).toEqual(COMPONENT_SHARDS);
  expect(plannedGroups('components', OUTPUTS, COMPONENT_SHARDS[1]?.groups)).toEqual([
    'ui:contracts:reports',
    'ui:contracts:shell',
  ]);
  const none = plan('integration', {
    outputs: { ...OUTPUTS, browser: 'false', shards: '[]', selected_components: '', component_shards: '[]' },
  });
  expect(none.jobs).toEqual(['plan', 'lint', 'fast', 'build', 'sql', 'check']);
  expect(none.skips.components).toContain('selects no component area');
});

test('a text-only plan runs its gates and the unit tests that read the change, with no Lint and no build', () => {
  const docs = {
    ...OUTPUTS,
    browser: 'false',
    shards: '[]',
    selected_lint: '',
    selected_static: 'static:docs,static:coverage',
    selected_unit: '',
    selected_sql: '',
    selected_components: '',
    component_shards: '[]',
    text_only: 'true',
  };
  for (const event of ['pr', 'integration'] as const) {
    const run = plan(event, { outputs: docs });
    expect(run.jobs).toEqual(['plan', 'fast', 'check']);
    expect(run.skips.lint).toContain('Only text changed');
    expect(run.skips.build).toContain('Only text changed');
  }
  expect(plannedGroups('fast', docs)).toEqual(['static:docs', 'static:coverage', 'step:text-tests']);
  // No build serves a shard and no unit suite stands behind the plan, so a contradiction plans nothing.
  for (const selected of [
    { browser: 'true', shards: JSON.stringify(SHARDS) },
    { selected_unit: 'unit:all' },
    { selected_sql: 'sql:grants' },
    { selected_devices: 'step:android-app' },
  ])
    expect(() => plan('integration', { outputs: { ...docs, ...selected } })).toThrow('text only');
});

test('the e-invoice check runs as its own job when the plan selects it, and is skipped with the reason otherwise', () => {
  const selected = { ...OUTPUTS, selected_invoices: 'step:e-invoices' };
  const run = plan('pr', { outputs: selected });
  expect(run.jobs).toContain('invoices');
  expect(plannedGroups('invoices', selected)).toEqual(['step:e-invoices']);
  const none = plan('pr');
  expect(none.jobs).not.toContain('invoices');
  expect(none.skips.invoices).toContain('selects no e-invoice check');
});

test('only integration and main run Android when selected', () => {
  const selected = { ...OUTPUTS, selected_devices: 'step:android-app' };
  const job = 'android';
  for (const event of ['integration', 'main'] as const) {
    const run = plan(event, { outputs: selected });
    expect(run.jobs).toContain(job);
    expect(jobShards(job, run)).toEqual(ANDROID_SHARDS);
    expect(plan(event).skips[job]).toContain('selects no device job');
  }
  // The release ships only after a green full run, so the phone must not hold one back.
  for (const event of ['pr', 'full'] as const) {
    const run = plan(event, { outputs: selected });
    expect(run.jobs).not.toContain(job);
    expect(jobShards(job, run)).toEqual([]);
    expect(run.skips[job]).toContain('once per landing');
  }
  expect(plannedGroups(job, selected)).toEqual(['step:android-app']);
});
