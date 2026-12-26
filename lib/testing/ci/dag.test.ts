// CI schedules the planned checks and isolates the jobs that can cancel a failed queue run.
// check:changed scans .github/workflows/*.{yml,yaml}
// check:changed scans scripts/ci/job.ts
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readWorkflow, WORKFLOWS_FOLDER } from '../ci-workflow';
import { EMPTY_OUTPUTS, planOf } from '../fixtures/ci-job-repository';
import { checkRun, parseScheduler } from './check';
import { CI_DAG, CI_JOBS, CI_TOOLS, type PrepareStep, PREPARE_STEPS } from './dag';
import { planRun } from './run-plan';

const root = resolve(import.meta.dir, '../../..');
const ci = readWorkflow('ci.yml');
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];

const stopAfter = ['components', 'sql', 'android', 'invoices'];

test('only the queue stop jobs may write, each after its own failure and only to cancel this run', () => {
  expect(ci.at('permissions')).toEqual({ contents: 'read' });
  for (const job of CI_JOBS)
    expect(JSON.stringify(ci.at('jobs', job, 'permissions') ?? {}), job).not.toContain('write');
  for (const job of stopAfter) {
    expect(ci.at('jobs', `stop-${job}`), job).toEqual({
      needs: job,
      if: `failure() && github.event_name == 'merge_group' && needs.${job}.result == 'failure'`,
      'runs-on': 'ubuntu-24.04',
      'timeout-minutes': 5,
      permissions: { actions: 'write' },
      steps: [
        {
          name: 'Cancel failed queue run',
          if: 'always()',
          env: { GH_TOKEN: '${{ github.token }}' },
          run: 'gh api --silent --method POST "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/cancel"',
        },
      ],
    });
  }
});

test('ci.yml holds exactly the planned jobs and their queue stop jobs', () => {
  const jobs = ci.at('jobs');
  if (!isRecord(jobs)) throw new Error('ci.yml has no jobs');
  expect(Object.keys(jobs).sort()).toEqual([...CI_JOBS, ...stopAfter.map((job) => `stop-${job}`)].sort());
  for (const job of CI_JOBS) {
    const name = ci.text('jobs', job, 'name').replace(' ${{ matrix.shard }}', '');
    expect(name).toBe(CI_DAG[job].name);
    expect(asList(ci.at('jobs', job, 'needs')).toSorted()).toEqual([...CI_DAG[job].needs].sort());
  }
});

test('only selected jobs run scripts/ci/job.ts, once each', () => {
  for (const job of CI_JOBS) {
    const steps = asList(ci.at('jobs', job, 'steps')).filter(isRecord);
    const bodies = steps.filter((step) => step.uses === './.github/actions/ci-job');
    expect(bodies.map((step) => (isRecord(step.with) ? step.with.job : undefined))).toEqual([job]);
    if (job !== 'plan' && job !== 'check')
      expect(ci.text('jobs', job, 'if')).toContain(
        `contains(fromJSON(needs.plan.outputs.jobs || '[]'), '${job}')`,
      );
  }
});

test('Check always judges the planned jobs without waiting for cancellation', () => {
  expect(ci.at('jobs', 'check', 'if')).toBe('always()');
  expect(ci.at('jobs', 'check', 'needs')).toEqual(CI_JOBS.filter((job) => job !== 'check'));
  const body = asList(ci.at('jobs', 'check', 'steps'))
    .filter(isRecord)
    .at(-1);
  expect(body?.env).toMatchObject({
    CI_NEEDS: '${{ toJSON(needs) }}',
    CI_PR_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
  });
});

test('a failed SQL job and the browser it stops both fail Check', () => {
  const failed = ci.text('jobs', 'stop-sql', 'needs');
  const outputs = {
    ...EMPTY_OUTPUTS,
    selected_sql: 'sql:grants',
    browser: 'true',
    shards: '[{"shard":1,"groups":"golden:p1-01"}]',
  };
  const plan = planOf(root, { plan: planRun({ event: 'integration', outputs, passedTree: undefined }) });
  const scheduler = parseScheduler(
    JSON.stringify({
      plan: { result: 'success' },
      [failed]: { result: 'failure' },
      browser: { result: 'cancelled' },
    }),
  );
  const verdict = checkRun({ run: plan, plan, results: [], scheduler });
  expect(verdict.passed).toBe(false);
  expect(verdict.lines).toContain('FAILED sql: the job ended failure');
  expect(verdict.lines).toContain('FAILED browser: the job ended cancelled');
});

test('the events map to the DAG events, and a draft becoming ready starts no second run (D1)', () => {
  expect(ci.at('on', 'pull_request', 'types')).toEqual(['opened', 'synchronize']);
  expect(ci.at('on', 'merge_group', 'types')).toEqual(['checks_requested']);
  const event = ci.text('env', 'CI_EVENT');
  for (const mapping of [
    "github.event_name == 'pull_request' && 'pr'",
    "github.event_name == 'merge_group' && 'integration'",
    "|| 'main'",
    "inputs.full || github.event_name == 'workflow_dispatch') && 'full'",
  ])
    expect(event).toContain(mapping);
  expect(ci.text('env', 'CI_BASE_SHA')).toContain(
    "github.event_name == 'merge_group' && github.event.merge_group.base_sha ||",
  );
});

test('a browser shard waits for the build by its need on Fast, never by polling the jobs API', () => {
  expect(ci.text('jobs', 'browser', 'if')).toContain("needs.fast.result == 'success'");
  // A failed Lint starts no shard either; a skipped one reused a pass.
  expect(ci.text('jobs', 'browser', 'if')).toContain(
    `contains(fromJSON('["success", "skipped"]'), needs.lint.result)`,
  );
  expect(JSON.stringify(ci.at('jobs', 'browser'))).not.toContain('/actions/runs/');
});

// A hosted runner has no reviewed wall-clock baseline, so a timed shard would fail its wall-clock
// group whatever its steps do (lib/testing/selection/ci-plan.test.ts checks the other workflows).
test("a browser shard runs the plan's groups untimed, one worker", () => {
  const job = readFileSync(resolve(import.meta.dir, '../../../scripts/ci/job.ts'), 'utf8');
  const browser = job.slice(job.indexOf('async function browser('), job.indexOf('function check('));
  expect(browser).toContain("verify(verificationGroups(), ['--jobs', '1', '--untimed', ...stopAtFailure])");
});

// The PR at the front leaves the queue at the first failure, and the entries behind it wait for the
// run to end. A PR, push, full, nightly or release run exists to find every failure.
test("a failed browser or component shard cancels the other shards only in the merge queue's run", () => {
  for (const job of ['browser', 'components'])
    expect(ci.at('jobs', job, 'strategy', 'fail-fast'), job).toBe(
      "${{ github.event_name == 'merge_group' }}",
    );
  expect(readWorkflow('date-lookahead.yml').at('jobs', 'leg', 'strategy', 'fail-fast')).toBe(false);
});

test("the browser and component jobs run one job per shard of the plan, each passing its shard's number", () => {
  for (const [job, output] of [
    ['browser', 'shards'],
    ['components', 'component_shards'],
  ] as const) {
    expect(ci.text('jobs', job, 'name')).toEndWith(' ${{ matrix.shard }}');
    expect(ci.at('jobs', job, 'strategy', 'matrix', 'include')).toBe(
      `\${{ fromJSON(needs.plan.outputs.${output} || '[]') }}`,
    );
    expect(ci.at('jobs', 'plan', 'outputs', output)).toBe(`\${{ steps.plan.outputs.${output} }}`);
    const body = asList(ci.at('jobs', job, 'steps'))
      .filter(isRecord)
      .find((step) => step.uses === './.github/actions/ci-job');
    expect(isRecord(body?.with) ? body.with.shard : undefined).toBe('${{ matrix.shard }}');
  }
});

// GitHub counts only the newest run of a workflow on a commit, so a run that an unchanged head
// starts displaces the head's Check: a body edit's run left #592's green Check "Expected" and the PR
// outside the queue (2026-11-23). So only ci.yml reports `Check`, and only a new head on any base
// starts it; retarget-notice.yml, which holds no Check, asks a retargeted PR for a new head.
/** The check run name GitHub gives a job: its `name`, or its id when it has none. */
const reportedName = (id: string, job: unknown): unknown => (isRecord(job) && 'name' in job ? job.name : id);

test('only ci.yml reports Check, and only a new head on any base starts its pull request run', () => {
  expect(reportedName('Check', { 'runs-on': 'ubuntu-24.04' })).toBe('Check');
  expect(reportedName('check', { name: 'Notice' })).toBe('Notice');
  const owners = readdirSync(resolve(root, WORKFLOWS_FOLDER))
    .filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'))
    .filter((file) => {
      const jobs = readWorkflow(file).at('jobs');
      return isRecord(jobs) && Object.entries(jobs).some(([id, job]) => reportedName(id, job) === 'Check');
    });
  expect(owners).toEqual(['ci.yml']);
  const on = ci.at('on');
  expect(isRecord(on) ? Object.keys(on).sort() : on).toEqual([
    'merge_group',
    'pull_request',
    'push',
    'workflow_call',
    'workflow_dispatch',
  ]);
  // Exactly these keys: no `edited`, `reopened` or label type, and no branch or path filter.
  expect(ci.at('on', 'pull_request')).toEqual({ types: ['opened', 'synchronize'] });
  // A skipped Check counts as passed, and a name GitHub may leave unevaluated never reads `Check`.
  expect(ci.text('jobs', 'check', 'if')).toStartWith('always()');
  expect(ci.text('jobs', 'check', 'name')).toBe('Check');
});

const PREPARE_CALL = /^bun scripts\/ci\/prepare\.ts ([a-z-]+)$/;

/** Whether a step's `if` can hold under these action inputs; clauses on anything else may hold. */
function mayRun(condition: unknown, inputs: Readonly<Record<string, string>>): boolean {
  if (typeof condition !== 'string') return true;
  return condition.split(' && ').every((clause) => {
    const match = /^inputs\.([a-z-]+) (==|!=) '([^']*)'$/.exec(clause.trim());
    if (!match) return true;
    const [, name = '', operator, value] = match;
    return (inputs[name] === value) === (operator === '==');
  });
}

/** The prepare.ts steps a list of workflow or action steps calls, composites expanded, in order. */
function prepareCalls(steps: unknown, inputs: Readonly<Record<string, string>> = {}): string[] {
  return asList(steps)
    .filter(isRecord)
    .filter((step) => mayRun(step.if, inputs))
    .flatMap((step) => {
      if (typeof step.run === 'string') {
        const call = PREPARE_CALL.exec(step.run.trim())?.[1];
        return call ? [call] : [];
      }
      const action =
        typeof step.uses === 'string' ? /^\.\/\.github\/actions\/([a-z-]+)$/.exec(step.uses)?.[1] : undefined;
      if (!action) return [];
      const composite: unknown = Bun.YAML.parse(
        readFileSync(resolve(root, '.github/actions', action, 'action.yml'), 'utf8'),
      );
      if (!isRecord(composite) || !isRecord(composite.runs)) return [];
      const declared = isRecord(composite.inputs) ? composite.inputs : {};
      const given = isRecord(step.with) ? step.with : {};
      const values = Object.fromEntries(
        Object.entries(declared).map(([name, input]) => [
          name,
          String(given[name] ?? (isRecord(input) ? (input.default ?? '') : '')),
        ]),
      );
      return prepareCalls(composite.runs.steps, values);
    });
}

test('every planned job calls exactly its prepare steps of the DAG, in order, through its actions', () => {
  for (const job of CI_JOBS)
    expect(prepareCalls(ci.at('jobs', job, 'steps')), job).toEqual([...CI_DAG[job].prepare]);
  const used = new Set<PrepareStep>(CI_JOBS.flatMap((job) => CI_DAG[job].prepare));
  expect(PREPARE_STEPS.filter((step) => !used.has(step))).toEqual([]);
});

// A closed loopback connection blocks its port for 60 s, and the images take longer to load. A job that
// needs only the environment starts the stack too when its cache misses.
test('the local-stack action keeps connections off the stack ports before it loads the images', () => {
  const action: unknown = Bun.YAML.parse(
    readFileSync(resolve(root, '.github/actions/local-stack/action.yml'), 'utf8'),
  );
  const steps = asList(isRecord(action) && isRecord(action.runs) ? action.runs.steps : []).filter(isRecord);
  const at = (command: string): number => steps.findIndex(({ run }) => String(run).startsWith(command));
  const ports = at('bun scripts/ci/prepare.ts stack-ports');
  expect(steps[ports]?.if).toBe("steps.start.outputs.start == 'true'");
  expect(ports).toBeLessThan(at('docker load'));
});

test('each planned job gets its DAG timeout and token access', () => {
  for (const job of CI_JOBS) {
    expect(ci.at('jobs', job, 'timeout-minutes'), job).toBe(CI_DAG[job].timeoutMinutes);
    const steps = asList(ci.at('jobs', job, 'steps')).filter(isRecord);
    const token = [ci.at('jobs', job, 'env'), ...steps.map((step) => step.env)].some(
      (env) => isRecord(env) && env.GH_TOKEN === '${{ github.token }}',
    );
    expect(token, job).toBe(CI_DAG[job].githubToken);
  }
});

test('prepare.ts pins the tools the actions install and key their caches by', () => {
  const action = (name: string) => readFileSync(resolve(root, '.github/actions', name, 'action.yml'), 'utf8');
  expect(action('setup')).toContain(`bun-version: ${CI_TOOLS.bun}\n`);
  expect(action('setup')).toContain(`node-version: ${CI_TOOLS.nodeMajor}\n`);
  expect(action('supabase-cli')).toContain(`version: ${CI_TOOLS.supabaseCli}\n`);
  expect(action('supabase-cli')).toContain(`key: supabase-cli-${CI_TOOLS.supabaseCli}-`);
  for (const key of ['supabase-environment-v1-', 'supabase-images-v3-ghcr-'])
    expect(action('local-stack')).toContain(`key: ${key}${CI_TOOLS.supabaseCli}-`);
});

// On Actions a job's process can read every other process of the job's user, so the sibling token
// lives only in one inline step that runs before any code of the tested checkout (its install
// scripts, its Bun configuration, its composites) and outside it. prepare.ts siblings then finds
// the clones in place and only reports a missing one.
test("on Actions the sibling token reaches only an inline clone step that runs before the checkout's code", () => {
  const holders: string[] = [];
  for (const job of CI_JOBS) {
    if (JSON.stringify(ci.at('jobs', job, 'env') ?? {}).includes('SIBLING_REPOSITORIES_TOKEN'))
      holders.push(`${job} (job)`);
    const steps = asList(ci.at('jobs', job, 'steps')).filter(isRecord);
    for (const [index, step] of steps.entries()) {
      if (!JSON.stringify(step.env ?? {}).includes('SIBLING_REPOSITORIES_TOKEN')) continue;
      holders.push(`${job} ${String(step.name)}`);
      const run = typeof step.run === 'string' ? step.run : '';
      expect(run, `${job}: ${String(step.name)}`).not.toMatch(/\bbun\b|\bnode\b|scripts\/|\.\//);
      expect(step['working-directory']).toBe('${{ runner.temp }}');
      // Only GitHub's own checkout runs before it.
      expect(
        steps.slice(0, index).map((earlier) => earlier.uses),
        `${job}: ${String(step.name)}`,
      ).toEqual([expect.stringMatching(/^actions\/checkout@[0-9a-f]{40}$/)]);
    }
  }
  expect(holders).toEqual(['fast Clone the sibling repositories']);
});
