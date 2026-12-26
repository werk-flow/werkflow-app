// `Check` fails closed: a missing, cancelled, failed or incomplete job fails it, a result of another
// Plan fails it, and a skipped job passes only with the plan's reason (lib/testing/ci/check.ts).
import { expect, test } from 'bun:test';
import { checkRun, parseScheduler, planIdentityOf, runPlanOf } from './check';
import { type CiJob, DEVICE_STEPS } from './dag';
import { type CiResult, parseResult, type RunPlan } from './results';
import { jobShards, plannedGroups } from './run-plan';

const TREE = 'a'.repeat(40);

function result(job: CiJob, overrides: Partial<CiResult> = {}): CiResult {
  return {
    version: 1,
    job,
    shard: null,
    event: 'integration',
    tree: TREE,
    commit: 'c'.repeat(40),
    base: 'b'.repeat(40),
    status: 'passed',
    groups: [],
    planReason: 'Selection by diff',
    reusedFrom: null,
    listGrowthApproved: false,
    producer: 'github-actions',
    runUrl: null,
    startedAt: '2026-11-20T20:00:00.000Z',
    completedAt: '2026-11-20T20:05:00.000Z',
    ...overrides,
  };
}

/** Every planner key a stored plan must hold, each with an empty selection. */
const EMPTY_OUTPUTS = {
  browser: 'false',
  full: 'false',
  full_reason: '',
  shards: '[]',
  static: '',
  sql: '',
  selected_lint: '',
  selected_static: '',
  selected_unit: '',
  selected_sql: '',
  selected_components: '',
  component_shards: '[]',
  selected_invoices: '',
  selected_devices: '',
  text_only: 'false',
};
const RUN_PLAN: RunPlan = {
  jobs: ['plan', 'lint', 'fast', 'sql', 'components', 'browser', 'check'],
  skips: {
    invoices: 'The plan selects no e-invoice check.',
    android: 'The plan selects no device job.',
    ios: 'The plan selects no device job.',
  },
  shards: [
    { shard: 1, groups: 'golden:p1-01' },
    { shard: 2, groups: 'audit:lab:calendar' },
  ],
  outputs: {
    ...EMPTY_OUTPUTS,
    browser: 'true',
    selected_lint: 'static:lint',
    selected_static: 'static:typecheck',
    selected_unit: 'unit:all',
    selected_sql: 'sql:grants',
    selected_components: 'ui:contracts:work,ui:contracts:reports',
    component_shards: JSON.stringify([
      { shard: 1, groups: 'ui:contracts:work' },
      { shard: 2, groups: 'ui:contracts:reports' },
    ]),
  },
};
const RUN = { tree: TREE, event: 'integration', runUrl: null, producer: null } as const;
const plan = result('plan', { plan: RUN_PLAN });
/** The results, each naming `owner` as the Plan it ran under. */
function boundTo(owner: CiResult, results: readonly CiResult[]): CiResult[] {
  if (!owner.plan) throw new Error('A Plan result holds its plan.');
  const identity = planIdentityOf(owner, owner.plan);
  return results.map((entry) => ({ ...entry, planIdentity: identity }));
}
/** A passed result of the job under `plan` that holds every group the plan gives it. */
const passed = (job: CiJob, shard: number | null = null): CiResult =>
  result(job, {
    planIdentity: planIdentityOf(plan, RUN_PLAN),
    shard,
    groups: plannedGroups(
      job,
      RUN_PLAN.outputs,
      jobShards(job, RUN_PLAN)?.find((entry) => entry.shard === shard)?.groups,
    ).map((id) => ({ id, outcome: 'passed', durationMs: 1 })),
  });
const passing = [
  passed('fast'),
  passed('lint'),
  passed('sql'),
  passed('components', 1),
  passed('components', 2),
  passed('browser', 1),
  passed('browser', 2),
];

test('every planned job passed and every skip has its reason: Check passes', () => {
  const verdict = checkRun({ run: RUN, plan, results: passing, scheduler: undefined });
  expect(verdict.passed).toBe(true);
  expect(verdict.lines).toContain('invoices: skipped. The plan selects no e-invoice check.');
  expect(verdict.lines).toContain('browser 2: passed');
});

test('Check reports the cost explanation from its passed Plan', () => {
  const notice = 'Planned integration cost 153.38 job-minutes (limit 118.35). Explained by the planner.';
  const explained = result('plan', {
    plan: { ...RUN_PLAN, outputs: { ...RUN_PLAN.outputs, ci_cost_notice: JSON.stringify([notice]) } },
  });
  const verdict = checkRun({
    run: RUN,
    plan: explained,
    results: boundTo(explained, passing),
    scheduler: undefined,
  });
  expect(verdict.passed).toBe(true);
  expect(verdict.lines.filter((line) => line === notice)).toEqual([notice]);
});

test('Check shows the denial only from the failed Plan of this run and attempt', () => {
  const denial =
    'Planned integration cost 153.38 job-minutes (limit 118.35).\nLargest selected groups: audit:visual';
  const scheduler = parseScheduler('{"plan":{"result":"failure"}}');
  const run = { ...RUN, runUrl: 'https://ci.example/this-run' };
  const denied = result('plan', { status: 'failed', attempt: 2, costDenial: denial, runUrl: run.runUrl });
  const check = (plan: CiResult) => checkRun({ run, plan, results: [], scheduler, attempt: 2 });
  expect(check(denied)).toEqual({ passed: false, lines: ['FAILED plan: the job ended failure', denial] });
  for (const stale of [{ attempt: 1 }, { runUrl: 'https://ci.example/other' }, { tree: 'b'.repeat(40) }])
    expect(check({ ...denied, ...stale }).lines).toEqual(['FAILED plan: the job ended failure']);
});

test('a missing job result fails Check, a missing shard included', () => {
  const missingSql = checkRun({
    run: RUN,
    plan,
    results: passing.filter((entry) => entry.job !== 'sql'),
    scheduler: undefined,
  });
  expect(missingSql.passed).toBe(false);
  expect(missingSql.lines).toContain('FAILED sql: no result');
  const missingShard = checkRun({ run: RUN, plan, results: passing.slice(0, -1), scheduler: undefined });
  expect(missingShard.lines).toContain('FAILED browser 2: no result');
});

test('a failed or incomplete job fails Check', () => {
  const failed = checkRun({
    run: RUN,
    plan,
    results: [...passing.slice(1), { ...passed('fast'), status: 'failed' }],
    scheduler: undefined,
  });
  expect(failed.lines).toContain('FAILED fast: failed');
  const running: CiResult = { ...passed('fast'), status: 'running', completedAt: null };
  expect(
    checkRun({ run: RUN, plan, results: [...passing.slice(1), running], scheduler: undefined }).lines,
  ).toContain('FAILED fast: the result is incomplete');
});

test("a cancelled or failed job by the scheduler's account fails Check, even beside a passed result", () => {
  const scheduler = parseScheduler(
    JSON.stringify({ plan: { result: 'success' }, sql: { result: 'cancelled', outputs: {} } }),
  );
  const verdict = checkRun({ run: RUN, plan, results: passing, scheduler });
  expect(verdict.passed).toBe(false);
  expect(verdict.lines).toContain('FAILED sql: the job ended cancelled');
});

test('an unexplained skip fails Check: a planned job the scheduler skipped, or a skip the plan gives no reason for', () => {
  const scheduler = parseScheduler(
    JSON.stringify({ plan: { result: 'success' }, components: { result: 'skipped' } }),
  );
  expect(checkRun({ run: RUN, plan, results: passing, scheduler }).lines).toContain(
    'FAILED components: the plan runs it, but the scheduler skipped it',
  );
  const silent = result('plan', { plan: { ...RUN_PLAN, skips: {} } });
  const verdict = checkRun({ run: RUN, plan: silent, results: passing, scheduler: undefined });
  expect(verdict.passed).toBe(false);
  expect(verdict.lines).toContain('FAILED invoices: skipped without a reason in the plan');
});

test("a missing or failed plan, an unreadable result and another tree's result fail Check", () => {
  expect(
    checkRun({
      run: RUN,
      plan: { unreadable: 'plan.json is missing' },
      results: passing,
      scheduler: undefined,
    }).passed,
  ).toBe(false);
  expect(
    checkRun({
      run: RUN,
      plan: result('plan', { status: 'failed', plan: RUN_PLAN }),
      results: passing,
      scheduler: undefined,
    }).passed,
  ).toBe(false);
  expect(
    checkRun({
      run: RUN,
      plan,
      results: [...passing, { unreadable: 'x.json is no JSON' }],
      scheduler: undefined,
    }).passed,
  ).toBe(false);
  const foreign = [...passing.slice(1), { ...passed('fast'), tree: 'f'.repeat(40) }];
  expect(checkRun({ run: RUN, plan, results: foreign, scheduler: undefined }).passed).toBe(false);
});

test('a browser or component job planned without a shard fails Check instead of passing on nothing', () => {
  const empty = result('plan', { plan: { ...RUN_PLAN, shards: [] } });
  expect(checkRun({ run: RUN, plan: empty, results: passing, scheduler: undefined }).lines).toContain(
    'FAILED browser: the plan runs it without a shard',
  );
  const noComponents = result('plan', {
    plan: { ...RUN_PLAN, outputs: { ...RUN_PLAN.outputs, component_shards: '[]' } },
  });
  expect(checkRun({ run: RUN, plan: noComponents, results: passing, scheduler: undefined }).lines).toContain(
    'FAILED components: the plan runs it without a shard',
  );
});

test('a missing component shard fails Check', () => {
  const missing = passing.filter((entry) => !(entry.job === 'components' && entry.shard === 2));
  expect(checkRun({ run: RUN, plan, results: missing, scheduler: undefined }).lines).toContain(
    'FAILED components 2: no result',
  );
});

test('a job skipped for an empty selection passes Check only with the reason the plan gives', () => {
  const reason = 'The plan selects no SQL group (lib/testing/selection/fast-tier.ts).';
  const skipped = { ...RUN_PLAN, jobs: RUN_PLAN.jobs.filter((job) => job !== 'sql') };
  const results = passing.filter((entry) => entry.job !== 'sql');
  const explained = result('plan', { plan: { ...skipped, skips: { ...skipped.skips, sql: reason } } });
  expect(checkRun({ run: RUN, plan: explained, results, scheduler: undefined }).lines).toContain(
    `sql: skipped. ${reason}`,
  );
  const silent = result('plan', { plan: skipped });
  expect(checkRun({ run: RUN, plan: silent, results, scheduler: undefined }).lines).toContain(
    'FAILED sql: skipped without a reason in the plan',
  );
});

test('a push whose tree already passed checks only its plan, and says which run stands for it', () => {
  const reused = result('plan', {
    event: 'main',
    reusedFrom: 'https://ci.example/runs/7',
    plan: {
      jobs: ['plan', 'check'],
      skips: Object.fromEntries(
        (['lint', 'fast', 'sql', 'components', 'invoices', 'android', 'ios', 'browser'] as const).map(
          (job) => [job, 'Tree passed.'],
        ),
      ),
      shards: [],
      outputs: EMPTY_OUTPUTS,
    },
  });
  const verdict = checkRun({
    run: { tree: TREE, event: 'main', runUrl: null, producer: null },
    plan: reused,
    results: [],
    scheduler: undefined,
  });
  expect(verdict.passed).toBe(true);
  expect(verdict.lines).toContain('The run reuses https://ci.example/runs/7.');
});

test('a plan the scheduler cancelled, or the plan of another tree or event, fails Check', () => {
  const cancelled = parseScheduler(JSON.stringify({ plan: { result: 'cancelled' } }));
  expect(checkRun({ run: RUN, plan, results: passing, scheduler: cancelled }).lines).toEqual([
    'FAILED plan: the job ended cancelled',
  ]);
  for (const other of [
    { tree: 'f'.repeat(40), event: 'integration', runUrl: null, producer: null },
    { tree: TREE, event: 'pr', runUrl: null, producer: null },
    { tree: TREE, event: 'integration', runUrl: 'https://ci.example/runs/9', producer: null },
  ] as const)
    expect(checkRun({ run: other, plan, results: passing, scheduler: undefined }).passed).toBe(false);
  const incomplete = result('plan', { plan: RUN_PLAN, completedAt: null });
  expect(checkRun({ run: RUN, plan: incomplete, results: passing, scheduler: undefined }).passed).toBe(false);
});

test('a passed result that lacks a planned group, or holds it unpassed, fails Check', () => {
  const empty = passing.map((entry) => (entry.shard === 2 ? { ...entry, groups: [] } : entry));
  expect(checkRun({ run: RUN, plan, results: empty, scheduler: undefined }).lines).toContain(
    'FAILED browser 2: no passed result for audit:lab:calendar, step:server',
  );
  const notRun = passing.map((entry) =>
    entry.job === 'sql'
      ? { ...entry, groups: entry.groups.map((group) => ({ ...group, outcome: 'not-run' as const })) }
      : entry,
  );
  expect(checkRun({ run: RUN, plan, results: notRun, scheduler: undefined }).passed).toBe(false);
});

test("another event's result of the same tree fails Check", () => {
  const otherEvent = [...passing.slice(1), { ...passed('fast'), event: 'pr' as const }];
  expect(checkRun({ run: RUN, plan, results: otherEvent, scheduler: undefined }).lines).toContain(
    `FAILED fast: a result of another run (pr, tree ${TREE}, run null)`,
  );
});

test("an earlier run's leftover result of the same tree and event fails Check", () => {
  const leftover = [...passing.slice(1), { ...passed('fast'), runUrl: 'https://ci.example/runs/1' }];
  const verdict = checkRun({ run: RUN, plan, results: leftover, scheduler: undefined });
  expect(verdict.passed).toBe(false);
  expect(verdict.lines).toContain('FAILED fast: no result');
});

test("a CI runner's Check fails on a plan or job result without a producer, which a changed checkout leaves", () => {
  const ciRun = { ...RUN, producer: 'github-actions' };
  expect(checkRun({ run: ciRun, plan, results: passing, scheduler: undefined }).passed).toBe(true);
  const dirtyFast = [...passing.slice(1), { ...passed('fast'), producer: null }];
  expect(checkRun({ run: ciRun, plan, results: dirtyFast, scheduler: undefined }).lines).toContain(
    'FAILED fast: it ran outside CI or on a checkout that differs from its commit',
  );
  const dirtyPlan = { ...plan, producer: null };
  expect(checkRun({ run: ciRun, plan: dirtyPlan, results: passing, scheduler: undefined }).passed).toBe(
    false,
  );
});

test("Check requires the scheduler's success for this run's Plan, so a rerun whose Plan failed cannot use an earlier attempt's plan", () => {
  for (const scheduled of [
    { plan: { result: 'failure' } },
    { plan: { result: 'skipped' } },
    { fast: { result: 'success' } },
  ]) {
    const verdict = checkRun({
      run: RUN,
      plan,
      results: passing,
      scheduler: parseScheduler(JSON.stringify(scheduled)),
    });
    expect(verdict.passed).toBe(false);
    expect(verdict.lines[0]).toStartWith('FAILED plan: the job ended');
  }
  const success = parseScheduler(JSON.stringify({ plan: { result: 'success' } }));
  expect(checkRun({ run: RUN, plan, results: passing, scheduler: success }).passed).toBe(true);
});

const CI_RUN = {
  tree: TREE,
  event: 'integration',
  runUrl: 'https://ci.example/runs/2',
  producer: 'mac-standin',
} as const;
const ciPlan = result('plan', { plan: RUN_PLAN, runUrl: CI_RUN.runUrl, producer: CI_RUN.producer });

test('a job takes a plan only of its own run and event, completed, passed and with a producer on a CI runner', () => {
  expect(runPlanOf(CI_RUN, ciPlan)).toEqual({
    result: ciPlan,
    plan: RUN_PLAN,
    identity: planIdentityOf(ciPlan, RUN_PLAN),
  });
  const refused: [string, CiResult | { unreadable: string }][] = [
    ['a stale plan of the same tree from another run', { ...ciPlan, runUrl: 'https://ci.example/runs/1' }],
    ['a plan without a run', { ...ciPlan, runUrl: null }],
    ['the plan of another event', { ...ciPlan, event: 'pr' }],
    ['the plan of another tree', { ...ciPlan, tree: 'f'.repeat(40) }],
    ['a plan still running', { ...ciPlan, status: 'running', completedAt: null }],
    ['a passed plan without completion', { ...ciPlan, completedAt: null }],
    ['a failed plan', { ...ciPlan, status: 'failed' }],
    ['a plan without its decision', { ...ciPlan, plan: undefined }],
    [
      'a plan without a selection key, which would read as an empty selection',
      {
        ...ciPlan,
        plan: {
          ...RUN_PLAN,
          outputs: Object.fromEntries(
            Object.entries(RUN_PLAN.outputs).filter(([key]) => key !== 'selected_sql'),
          ),
        },
      },
    ],
    ['a plan without a producer', { ...ciPlan, producer: null }],
    ['a missing plan', { unreadable: 'plan.json is missing' }],
  ];
  for (const [name, refusedPlan] of refused)
    expect([name, 'problem' in runPlanOf(CI_RUN, refusedPlan)]).toEqual([name, true]);
  // A workstation run takes a workstation plan; its results never count.
  const workstation = { ...CI_RUN, runUrl: null, producer: null };
  expect(runPlanOf(workstation, { ...ciPlan, runUrl: null, producer: null })).toHaveProperty('plan');
});

test('the orchestrator takes the plan of a commit from before the midnight job ended, with the identity its jobs name', () => {
  const plan: RunPlan = { ...RUN_PLAN, skips: { ...RUN_PLAN.skips, midnight: 'No browser shard waits.' } };
  const older = parseResult(JSON.stringify({ ...ciPlan, plan }));
  expect(runPlanOf(CI_RUN, older ?? { unreadable: 'no valid result' })).toHaveProperty(
    'identity',
    planIdentityOf(ciPlan, plan),
  );
});

test('Check refuses a stale plan of the same tree from another run', () => {
  const stale = { ...ciPlan, runUrl: 'https://ci.example/runs/1' };
  const results = boundTo(
    ciPlan,
    passing.map((entry) => ({ ...entry, runUrl: CI_RUN.runUrl })),
  );
  expect(checkRun({ run: CI_RUN, plan: ciPlan, results, scheduler: undefined }).passed).toBe(true);
  expect(checkRun({ run: CI_RUN, plan: stale, results, scheduler: undefined }).passed).toBe(false);
});

const omit = (skips: RunPlan['skips'], jobs: readonly CiJob[]): RunPlan['skips'] =>
  Object.fromEntries(Object.entries(skips).filter(([name]) => !jobs.some((job) => job === name)));

test('a planned e-invoice check holds Check until its step passed, so a red Mustang or veraPDF result cannot merge', () => {
  const withInvoices: RunPlan = {
    ...RUN_PLAN,
    jobs: [...RUN_PLAN.jobs, 'invoices'],
    skips: omit(RUN_PLAN.skips, ['invoices']),
    outputs: { ...RUN_PLAN.outputs, selected_invoices: 'step:e-invoices' },
  };
  const invoicePlan = result('plan', { plan: withInvoices });
  const step = (outcome: 'passed' | 'failed') =>
    result('invoices', {
      status: outcome,
      groups: [{ id: 'step:e-invoices', outcome, durationMs: 1 }],
    });
  const verdict = (results: CiResult[]) =>
    checkRun({
      run: RUN,
      plan: invoicePlan,
      results: boundTo(invoicePlan, [...passing, ...results]),
      scheduler: undefined,
    });
  expect(verdict([]).lines).toContain('FAILED invoices: no result');
  expect(verdict([step('failed')]).lines).toContain('FAILED invoices: failed');
  expect(verdict([step('passed')]).passed).toBe(true);
});

test('a result of another Plan of the run fails Check, whatever differs, and so does a result that names no Plan', () => {
  const replanned: [string, CiResult][] = [
    ['another base', { ...plan, base: 'e'.repeat(40) }],
    ['another attempt', { ...plan, attempt: 2, startedAt: '2026-11-20T21:00:00.000Z' }],
    ['another decision', { ...plan, plan: { ...RUN_PLAN, skips: { ...RUN_PLAN.skips, sql: 'None.' } } }],
  ];
  for (const [name, other] of replanned) {
    const verdict = checkRun({ run: RUN, plan: other, results: passing, scheduler: undefined });
    expect([name, verdict.passed]).toEqual([name, false]);
    expect(verdict.lines).toContain(
      `FAILED fast: it ran under the Plan of attempt unknown started ${plan.startedAt} on base ${plan.base}, not this run's Plan`,
    );
  }
  const unbound = [...passing.slice(1), { ...passed('fast'), planIdentity: undefined }];
  expect(checkRun({ run: RUN, plan, results: unbound, scheduler: undefined }).lines).toContain(
    'FAILED fast: the result names no Plan',
  );
});

test("a rerun of failed jobs keeps its Plan, so Check passes on the first attempt's results beside the rerun's", () => {
  const first = result('plan', { plan: RUN_PLAN, attempt: 1 });
  const results = boundTo(first, [
    ...passing.slice(0, -1).map((entry) => ({ ...entry, attempt: 1 })),
    { ...passed('browser', 2), attempt: 2 },
  ]);
  expect(checkRun({ run: RUN, plan: first, results, scheduler: undefined }).passed).toBe(true);
});

test('a missing, failed or skipped device job fails Check once the plan selects it', () => {
  const devices = ['android', 'ios'] as const;
  const plan: RunPlan = {
    ...RUN_PLAN,
    jobs: [...RUN_PLAN.jobs, ...devices],
    skips: omit(RUN_PLAN.skips, devices),
    outputs: { ...RUN_PLAN.outputs, selected_devices: Object.values(DEVICE_STEPS).join() },
  };
  const phonePlan = result('plan', { plan });
  const ended = (job: 'android' | 'ios', outcome: 'passed' | 'failed') =>
    result(job, { status: outcome, groups: [{ id: DEVICE_STEPS[job], outcome, durationMs: 1 }] });
  const scheduled = (states: Partial<Record<CiJob, string>>) =>
    parseScheduler(
      JSON.stringify(
        Object.fromEntries(
          plan.jobs
            .filter((job) => job !== 'check')
            .map((job) => [job, { result: states[job] ?? 'success' }]),
        ),
      ),
    );
  const verdict = (results: CiResult[], states: Partial<Record<CiJob, string>> = {}) =>
    checkRun({
      run: RUN,
      plan: phonePlan,
      results: boundTo(phonePlan, [...passing, ...results]),
      scheduler: scheduled(states),
    });
  expect(verdict([ended('android', 'passed'), ended('ios', 'passed')]).passed).toBe(true);
  for (const job of devices) {
    const other = ended(job === 'android' ? 'ios' : 'android', 'passed');
    expect(verdict([other]).lines).toContain(`FAILED ${job}: no result`);
    expect(verdict([other, ended(job, 'failed')]).lines).toContain(`FAILED ${job}: failed`);
    const skipped = verdict([other], { [job]: 'skipped' });
    expect(skipped.passed).toBe(false);
    expect(skipped.lines).toContain(`FAILED ${job}: the plan runs it, but the scheduler skipped it`);
  }
});
