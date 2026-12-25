// Which jobs a run executes: the fast tier for a PR, browser shards once in the integration run,
// nothing for a push whose tree already passed, and reuse only where a receipt stands
// (lib/testing/ci/run-plan.ts).
import { expect, test } from 'bun:test';
import type { CiEvent } from './dag';
import type { ReuseKey } from './reuse';
import { jobShards, midnightNotice, plannedGroups, plannedWork, planRun } from './run-plan';

const TREE = 'a'.repeat(40);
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
  midnight_until: '',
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
const nothingReused = (): undefined => undefined;

const plan = (
  event: CiEvent,
  options: {
    outputs?: Record<string, string>;
    passedTree?: string;
    reused?: (key: ReuseKey) => string | undefined;
  } = {},
) =>
  planRun({
    event,
    tree: TREE,
    base: 'e'.repeat(40),
    listGrowthApproved: false,
    outputs: options.outputs ?? OUTPUTS,
    passedTree: options.passedTree,
    reused: options.reused ?? nothingReused,
  });

test("every reuse key names the base the run's Plan diffed against", () => {
  const keys: ReuseKey[] = [];
  plan('integration', { reused: (key) => (keys.push(key), undefined) });
  expect(keys.length).toBeGreaterThan(0);
  expect(new Set(keys.map((key) => key.base))).toEqual(new Set(['e'.repeat(40)]));
});

test("a pull request's run plans no browser shard and no midnight wait, and says why", () => {
  const pr = plan('pr', { outputs: { ...OUTPUTS, midnight_until: '2026-11-20T23:10:00.000Z' } });
  expect(pr.jobs).toEqual(['plan', 'lint', 'fast', 'sql', 'check']);
  expect(pr.shards).toEqual([]);
  expect(pr.outputs).toMatchObject({ browser: 'false', shards: '[]', midnight_until: '' });
  expect(pr.skips.browser).toContain('owner decision D1');
  expect(pr.skips.midnight).toContain('owner decision D1');
});

test('a PR defers component contracts to integration without changing the selected areas', () => {
  const pr = plan('pr');
  const integration = plan('integration');
  expect({
    prJobs: pr.jobs,
    prShards: jobShards('components', pr),
    prWork: plannedWork('pr', OUTPUTS).filter((entry) => entry.startsWith('components:')),
    deferred: pr.skips.components?.includes('before merge'),
    integrationRunsComponents: integration.jobs.includes('components'),
    integrationShards: jobShards('components', integration),
  }).toEqual({
    prJobs: ['plan', 'lint', 'fast', 'sql', 'check'],
    prShards: [],
    prWork: [],
    deferred: true,
    integrationRunsComponents: true,
    integrationShards: COMPONENT_SHARDS,
  });
});

test('the integration, main and full runs run the selected shards and the midnight hold', () => {
  for (const event of ['integration', 'main', 'full'] as const) {
    const run = plan(event, { outputs: { ...OUTPUTS, midnight_until: '2026-11-20T23:10:00.000Z' } });
    expect(run.jobs).toEqual(['plan', 'lint', 'fast', 'sql', 'components', 'midnight', 'browser', 'check']);
    expect(run.shards).toEqual(SHARDS);
  }
  const daytime = plan('integration');
  expect(daytime.jobs).not.toContain('midnight');
  expect(daytime.skips.midnight).toBe('No browser shard waits for the midnight start window.');
});

test('the midnight notice comes from the final plan: only while a browser shard left to run waits', () => {
  const holding = { ...OUTPUTS, midnight_until: '2026-11-20T23:10:00.000Z' };
  const waits = midnightNotice(plan('integration', { outputs: holding }), false);
  expect(waits).toContain('the browser shards start at 2026-11-20T23:10:00.000Z');
  expect(waits).not.toContain('proof run');
  expect(midnightNotice(plan('integration', { outputs: holding }), true)).toContain('(proof run)');
  const oneReused = plan('integration', {
    outputs: holding,
    reused: (key) => (key.job === 'browser' && key.shard === 1 ? 'https://ci.example/runs/4' : undefined),
  });
  expect(midnightNotice(oneReused, false)).toBe(waits);
  const allReused = plan('integration', {
    outputs: holding,
    reused: (key) => (key.job === 'browser' ? 'https://ci.example/runs/4' : undefined),
  });
  expect(midnightNotice(allReused, false)).toBeUndefined();
  expect(midnightNotice(plan('pr', { outputs: holding }), false)).toBeUndefined();
  expect(midnightNotice(plan('integration'), false)).toBeUndefined();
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
    'midnight_until',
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
  for (const job of [
    'lint',
    'fast',
    'sql',
    'components',
    'invoices',
    'android',
    'ios',
    'midnight',
    'browser',
  ] as const)
    expect(pushed.skips[job]).toBe('The integration run https://ci.example/runs/7 passed this exact tree.');
  // An empty run URL names no run: the push runs its jobs.
  expect(plan('main', { passedTree: '' }).jobs).toContain('fast');
  // Only a push reuses a whole run: a queue run of the same tree still runs.
  expect(plan('integration', { passedTree: 'https://ci.example/runs/7' }).jobs).toContain('browser');
});

test("a plan records its event's required work before reuse: every job's groups, each shard's included", () => {
  const work = [
    'browser:audit:lab:calendar',
    'browser:audit:visual:one',
    'browser:audit:visual:two',
    'browser:golden:p1-01',
    'browser:step:server',
    'components:ui:contracts:reports',
    'components:ui:contracts:shell',
    'components:ui:contracts:work',
    'lint:static:lint',
    'fast:static:typecheck',
    'fast:static:docs',
    'fast:unit:all',
    'fast:step:build',
    'sql:sql:grants',
    'sql:sql:history',
    'sql:step:types',
    'sql:step:advisors',
    'sql:step:seed',
  ].toSorted();
  expect(plannedWork('integration', OUTPUTS)).toEqual(work);
  expect(plannedWork('main', OUTPUTS)).toEqual(work);
  // A reused shard is still required work: reuse decides who ran it, not what the run needs.
  const reusedShard = plan('integration', {
    reused: (key) => (key.job === 'browser' && key.shard === 1 ? 'https://ci.example/runs/3' : undefined),
  });
  expect(reusedShard.work).toEqual(work);
  // A pull request's run requires no browser group (owner decision D1).
  expect(plannedWork('pr', OUTPUTS).some((entry) => entry.startsWith('browser:'))).toBe(false);
  // A push that reuses a passed tree records the work that run stood for.
  expect(plan('main', { passedTree: 'https://ci.example/runs/7' }).work).toEqual(work);
  const withoutSql = Object.fromEntries(Object.entries(OUTPUTS).filter(([key]) => key !== 'selected_sql'));
  expect(() => plannedWork('main', withoutSql)).toThrow('selected_sql');
});

test('a reused job and a reused shard do not run; the key carries the steps and the approval', () => {
  const keys: ReuseKey[] = [];
  const run = plan('integration', {
    reused: (key) => {
      keys.push(key);
      return key.job === 'sql' ||
        key.groups.includes('golden:p1-01') ||
        key.groups.includes('ui:contracts:work')
        ? 'https://ci.example/runs/3'
        : undefined;
    },
  });
  expect(run.jobs).toEqual(['plan', 'lint', 'fast', 'components', 'browser', 'check']);
  expect(run.skips.sql).toContain('https://ci.example/runs/3');
  expect(run.shards).toEqual(SHARDS.slice(0, 1));
  expect(keys).toContainEqual({
    job: 'sql',
    shard: null,
    tree: TREE,
    base: 'e'.repeat(40),
    groups: ['sql:grants', 'sql:history', 'step:types', 'step:advisors', 'step:seed'],
    listGrowthApproved: false,
  });
  expect(run.outputs.component_shards).toBe(JSON.stringify(COMPONENT_SHARDS.slice(1)));
  expect(keys).toContainEqual({
    job: 'components',
    shard: 2,
    tree: TREE,
    base: 'e'.repeat(40),
    groups: ['ui:contracts:reports', 'ui:contracts:shell'],
    listGrowthApproved: false,
  });
  expect(keys.some((key) => key.job === 'fast')).toBe(false);
  // A shard's key carries its number, so a receipt of shard 2 never stands for shard 1.
  expect(keys.filter((key) => key.job === 'browser').map((key) => key.shard)).toEqual([1, 2]);
  // The plan names each reuse with its run, so the cost summary counts the hits (lib/testing/ci-cost/summary.ts).
  expect(run.reused).toEqual([
    { job: 'browser', shard: 2, runUrl: 'https://ci.example/runs/3' },
    { job: 'components', shard: 1, runUrl: 'https://ci.example/runs/3' },
    { job: 'sql', shard: null, runUrl: 'https://ci.example/runs/3' },
  ]);
});

test('every shard reused skips the browser job and its midnight hold', () => {
  const run = plan('integration', {
    outputs: { ...OUTPUTS, midnight_until: '2026-11-20T23:10:00.000Z' },
    reused: (key) => (key.job === 'browser' ? 'https://ci.example/runs/4' : undefined),
  });
  expect(run.jobs).toEqual(['plan', 'lint', 'fast', 'sql', 'components', 'check']);
  expect(run.skips.browser).toContain('shard 1 by https://ci.example/runs/4');
  expect(run.outputs.midnight_until).toBe('');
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
  // Checked before reuse: a shard that every receipt stands for still has to hold its groups.
  const reusedAll = (): string => 'https://ci.example/runs/6';
  for (const [name, changed] of broken) {
    let refused = false;
    try {
      plan('pr', { outputs: { ...OUTPUTS, ...changed }, reused: reusedAll });
    } catch {
      refused = true;
    }
    expect([name, refused]).toEqual([name, true]);
  }
});

test("Lint runs alone, and Fast exactly the plan's selected static gates and unit groups, then the build", () => {
  expect(plannedGroups('lint', OUTPUTS)).toEqual(['static:lint']);
  expect(plannedGroups('fast', OUTPUTS)).toEqual([
    'static:typecheck',
    'static:docs',
    'unit:all',
    'step:build',
  ]);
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
  expect(none.jobs).toEqual(['plan', 'lint', 'fast', 'check']);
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
  expect(none.jobs).toEqual(['plan', 'lint', 'fast', 'sql', 'check']);
  expect(none.skips.components).toContain('selects no component area');
  const reused = plan('integration', {
    reused: (key) => (key.job === 'components' ? 'https://ci.example/runs/5' : undefined),
  });
  expect(reused.jobs).not.toContain('components');
  expect(reused.skips.components).toContain('shard 2 by https://ci.example/runs/5');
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
  const reused = plan('integration', {
    outputs: selected,
    reused: (key) =>
      key.job === 'invoices' && key.groups.join() === 'step:e-invoices'
        ? 'https://ci.example/runs/5'
        : undefined,
  });
  expect(reused.jobs).not.toContain('invoices');
  expect(reused.skips.invoices).toContain('https://ci.example/runs/5');
});

test('selected device jobs run once per landing: in the integration run and its push, never on a pull request or in a full run', () => {
  const selected = { ...OUTPUTS, selected_devices: 'step:android-app,step:ios-app' };
  for (const job of ['android', 'ios'] as const) {
    for (const event of ['integration', 'main'] as const) {
      expect(plan(event, { outputs: selected }).jobs).toContain(job);
      expect(plannedWork(event, selected)).toContain(`${job}:step:${job}-app`);
      expect(plan(event).skips[job]).toContain('selects no device job');
    }
    // The release ships only after a green full run, so the phone must not hold one back.
    for (const event of ['pr', 'full'] as const) {
      const run = plan(event, { outputs: selected });
      expect(run.jobs).not.toContain(job);
      expect(run.skips[job]).toContain('once per landing');
      expect(plannedWork(event, selected).filter((work) => work.startsWith(job))).toEqual([]);
    }
    expect(plannedGroups(job, selected)).toEqual([`step:${job}-app`]);
  }
});
