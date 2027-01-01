// A job body keeps the runner contract of scripts/ci/job.ts: a job runs only by its own run's plan,
// its gates see the base that plan recorded, no child process learns the producer, and a push reuses
// a passed merge-queue run only from a clean checkout. Each case runs the real job.ts.
import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import {
  EMPTY_OUTPUTS,
  fixture,
  git,
  inFolder,
  RUN_URL,
  runJob,
  writePlan,
} from '../fixtures/ci-job-repository';
import { CI_JOBS } from './dag';
import { type CiResult, readResult, resultFileName, type RunPlan } from './results';

test("Fast's migration gate sees the plan's base, and no child of Fast or Build sees the job's producer", () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const run = join(folder, 'run');
    const dumps = join(folder, 'dumps');
    mkdirSync(dumps);
    writePlan(root, run);
    for (const job of ['fast', 'build'] as const) {
      const code = runJob(root, job, {
        CI_EVENT: 'integration',
        CI_RESULTS_DIR: run,
        CI_PRODUCER: 'github-actions',
        CI_RUN_URL: RUN_URL,
        ENV_DUMP_DIR: dumps,
      });
      expect([job, code]).toEqual([job, 0]);
      expect(readResult(join(run, resultFileName(job, null)))).toMatchObject({
        status: 'passed',
        producer: 'github-actions',
      });
    }
    const seen = (name: string): Record<string, string> =>
      JSON.parse(readFileSync(join(dumps, `${name}.json`), 'utf8'));
    expect(seen('static:migration-order')).toMatchObject({ CI: 'true', CI_BASE_SHA: 'd'.repeat(40) });
    expect(seen('static:migration-order')).not.toHaveProperty('GITHUB_ACTIONS');
    for (const child of ['static:migration-order', 'env-local', 'build'])
      expect(seen(child)).not.toHaveProperty('CI_PRODUCER');
  });
});

test('a job records its cost and the runner measurement inputs, and an unreadable input warns without failing it', () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const run = join(folder, 'run');
    const dumps = join(folder, 'dumps');
    mkdirSync(dumps);
    writePlan(root, run);
    const build = (measurement: Record<string, string>): CiResult => {
      const code = runJob(root, 'build', {
        CI_EVENT: 'integration',
        CI_RESULTS_DIR: run,
        CI_PRODUCER: 'github-actions',
        CI_RUN_URL: RUN_URL,
        ENV_DUMP_DIR: dumps,
        ...measurement,
      });
      const result = readResult(join(run, resultFileName('build', null)));
      if ('unreadable' in result) throw new Error(result.unreadable);
      expect([measurement, code]).toEqual([measurement, 0]);
      return result;
    };
    const measured = build({ CI_PRS: '12', CI_RUN_ATTEMPT: '2' });
    expect(measured).toMatchObject({ prs: [12], attempt: 2 });
    expect(measured.cost).toEqual({
      machineStart: true,
      // Build's build is a gate, not setup.
      setupMs: 0,
      wallMs: Date.parse(measured.completedAt ?? '') - Date.parse(measured.startedAt),
    });
    // Each unreadable input leaves a readable result, so Check still reads it.
    for (const inputs of [
      { CI_PRS: 'twelve', CI_RUN_ATTEMPT: 'x' },
      { CI_PRS: '9007199254740992', CI_RUN_ATTEMPT: '9007199254740992' },
    ])
      expect(build(inputs)).toMatchObject({ status: 'passed', prs: [], attempt: null });
  });
});

test('a job whose checkout changed while it ran, by an edit or a new commit, fails, and its receipt has no producer', () => {
  inFolder((folder) => {
    for (const change of ['edit', 'commit']) {
      const root = fixture(join(folder, change));
      const run = join(folder, change, 'run');
      const dumps = join(folder, change, 'dumps');
      mkdirSync(dumps);
      writePlan(root, run);
      const code = runJob(root, 'fast', {
        CI_EVENT: 'integration',
        CI_RESULTS_DIR: run,
        CI_PRODUCER: 'github-actions',
        CI_RUN_URL: RUN_URL,
        ENV_DUMP_DIR: dumps,
        CHANGE_CHECKOUT: change,
      });
      const fast = readResult(join(run, resultFileName('fast', null)));
      expect([change, code, fast]).toMatchObject([change, 1, { status: 'failed', producer: null }]);
    }
  });
});

test('a job whose commit moves right after it reads its tree fails, and its receipt names one commit and its tree', () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const run = join(folder, 'run');
    const dumps = join(folder, 'dumps');
    mkdirSync(dumps);
    // A git on PATH that commits once, right after the job's first read of a tree.
    const bin = join(folder, 'bin');
    mkdirSync(bin);
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(
      join(bin, 'git'),
      `#!/bin/sh
"${realGit}" "$@"
code=$?
case "$*" in
  *rev-parse*'^{tree}'*)
    if [ ! -e "${join(folder, 'moved')}" ]; then
      touch "${join(folder, 'moved')}"
      echo '// moved' >> scripts/ci-plan.ts
      "${realGit}" -c user.name=ci -c user.email=ci@example.invalid commit --quiet --all --message moved
    fi
    ;;
esac
exit $code
`,
      { mode: 0o755 },
    );
    writePlan(root, run);
    const code = runJob(root, 'fast', {
      CI_EVENT: 'integration',
      CI_RESULTS_DIR: run,
      CI_PRODUCER: 'github-actions',
      CI_RUN_URL: RUN_URL,
      ENV_DUMP_DIR: dumps,
      PATH: `${bin}:${process.env.PATH}`,
    });
    const fast = readResult(join(run, resultFileName('fast', null)));
    if ('unreadable' in fast) throw new Error(fast.unreadable);
    expect(git(root, 'rev-parse', `${fast.commit}^{tree}`)).toBe(fast.tree);
    expect([code, fast.status, fast.producer]).toEqual([1, 'failed', null]);
  });
});

test('a job refuses a stale same-tree plan of another run, event or a plan without a producer, and fails', () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const dumps = join(folder, 'dumps');
    mkdirSync(dumps);
    for (const [name, overrides] of [
      ['another run', { runUrl: 'https://ci.example/runs/1' }],
      ['another event', { event: 'pr' }],
      ['no producer', { producer: null }],
      ['incomplete', { completedAt: null }],
    ] as const) {
      const run = join(folder, name);
      writePlan(root, run, overrides);
      const code = runJob(root, 'fast', {
        CI_EVENT: 'integration',
        CI_RESULTS_DIR: run,
        CI_PRODUCER: 'github-actions',
        CI_RUN_URL: RUN_URL,
        ENV_DUMP_DIR: dumps,
      });
      const fast = readResult(join(run, resultFileName('fast', null)));
      expect([name, code, 'status' in fast && fast.status]).toEqual([name, 1, 'failed']);
    }
    // No gate ran by a refused plan.
    expect(spawnSync('ls', [dumps], { encoding: 'utf8' }).stdout).toBe('');
  });
});

/** The skips of a plan that runs only Plan and Check. */
const everyJobSkipped = (reason: string): RunPlan['skips'] =>
  Object.fromEntries(CI_JOBS.filter((job) => job !== 'plan' && job !== 'check').map((job) => [job, reason]));

/** Plan of a push of the fixture's commit on GitHub Actions, where `gh` prints `answer` for the queue's runs. */
function pushPlan(root: string, folder: string, answer: string): CiResult {
  const bin = join(folder, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(folder, 'answer.json'), answer);
  // No answer: the API call fails.
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\ntest -s "$GH_ANSWER" && cat "$GH_ANSWER"\n');
  chmodSync(join(bin, 'gh'), 0o755);
  const run = join(folder, 'run');
  const code = runJob(root, 'plan', {
    CI_EVENT: 'main',
    CI_BASE_SHA: 'HEAD',
    CI_RESULTS_DIR: run,
    CI_PRODUCER: 'github-actions',
    CI_RUN_URL: RUN_URL,
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: 'o/r',
    GH_ANSWER: join(folder, 'answer.json'),
    PATH: `${bin}:${process.env.PATH}`,
  });
  expect(code).toBe(0);
  const plan = readResult(join(run, resultFileName('plan', null)));
  if ('unreadable' in plan) throw new Error(plan.unreadable);
  return plan;
}

test('a push reuses the green merge-queue run of its commit, and runs its jobs from a changed checkout or without a readable answer', () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const queueRun = 'https://ci.example/runs/1';
    const answer = JSON.stringify([
      {
        workflow_runs: [
          {
            head_sha: git(root, 'rev-parse', 'HEAD'),
            status: 'completed',
            conclusion: 'success',
            html_url: queueRun,
          },
        ],
      },
    ]);
    const reused = pushPlan(root, folder, answer);
    expect(reused).toMatchObject({ status: 'passed', reusedFrom: queueRun });
    expect(reused.plan?.jobs).toEqual(['plan', 'check']);
    const everyJob = ['plan', 'lint', 'fast', 'build', 'sql', 'components', 'check'];
    for (const unreadable of ['', '{'])
      expect(pushPlan(root, folder, unreadable)).toMatchObject({
        reusedFrom: null,
        plan: { jobs: everyJob },
      });
    writeFileSync(join(root, 'untracked'), '');
    expect(pushPlan(root, folder, answer)).toMatchObject({
      producer: null,
      reusedFrom: null,
      plan: { jobs: everyJob },
    });
  });
});

test('Plan records the commit its base names, so the planner and the result agree on one commit', () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const run = join(folder, 'run');
    expect(runJob(root, 'plan', { CI_EVENT: 'integration', CI_BASE_SHA: 'HEAD', CI_RESULTS_DIR: run })).toBe(
      0,
    );
    expect(readResult(join(run, resultFileName('plan', null)))).toMatchObject({
      status: 'passed',
      base: git(root, 'rev-parse', 'HEAD'),
    });
  });
});

/** The planner's outputs as `$GITHUB_OUTPUT` lines, for the fixture's PLAN_OUTPUT. */
const plannerLines = (outputs: Record<string, string>): string =>
  Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');

/**
 * An integration run of the fixture, `https://ci.example/runs/1`, whose attempt 1 planned against
 * `base` (only Fast, unless `plan` says otherwise), and whose planner selects only Lint and Fast.
 */
function integrationAttempt(root: string, folder: string, base: string, plan?: RunPlan) {
  const run = join(folder, 'run');
  const dumps = join(folder, 'dumps');
  mkdirSync(dumps);
  const runUrl = 'https://ci.example/runs/1';
  writePlan(root, run, { runUrl, base, ...(plan ? { plan } : {}) });
  return {
    CI_EVENT: 'integration',
    CI_RESULTS_DIR: run,
    CI_PRODUCER: 'github-actions',
    CI_RUN_URL: runUrl,
    ENV_DUMP_DIR: dumps,
    PLAN_OUTPUT: plannerLines({
      ...EMPTY_OUTPUTS,
      static: 'static:migration-order',
      selected_lint: 'static:lint',
      selected_static: 'static:migration-order',
    }),
  };
}

test("an attempt that plans again never passes Check on an earlier Plan's result", () => {
  inFolder((folder) => {
    const root = fixture(folder);
    // Two bases of one tree: attempt 1 planned against A, attempt 2 plans against B.
    git(root, 'commit', '--quiet', '--allow-empty', '--message', 'base B');
    const [baseA, baseB] = [git(root, 'rev-parse', 'HEAD~1'), git(root, 'rev-parse', 'HEAD')];
    const integration = integrationAttempt(root, folder, baseA);
    expect(runJob(root, 'fast', { ...integration, CI_RUN_ATTEMPT: '1' })).toBe(0);
    // Attempt 1's Fast result stays in the run's folder. A Check that passed on it would let a push
    // on B reuse the run without anything having run against B.
    const second = { ...integration, CI_RUN_ATTEMPT: '2' };
    expect(runJob(root, 'plan', { ...second, CI_BASE_SHA: baseB })).toBe(0);
    expect(readResult(join(integration.CI_RESULTS_DIR, resultFileName('plan', null)))).toMatchObject({
      base: baseB,
      plan: { jobs: ['plan', 'lint', 'fast', 'build', 'check'] },
    });
    // Lint and Build pass under the new Plan, so only Fast's earlier result can fail Check.
    for (const job of ['lint', 'build'] as const) expect(runJob(root, job, second)).toBe(0);
    expect(runJob(root, 'check', second)).toBe(1);
  });
});

test("a rerun of the failed jobs keeps its Plan, so Check passes on the first attempt's results", () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const head = git(root, 'rev-parse', 'HEAD');
    const integration = integrationAttempt(root, folder, head, {
      jobs: ['plan', 'fast', 'components', 'check'],
      skips: {
        lint: 'None.',
        build: 'None.',
        sql: 'None.',
        invoices: 'None.',
        android: 'None.',
        browser: 'None.',
      },
      shards: [],
      outputs: {
        ...EMPTY_OUTPUTS,
        selected_static: 'static:migration-order',
        selected_components: 'ui:contracts:work',
        component_shards: '[{"shard":1,"groups":"ui:contracts:work"}]',
      },
    });
    expect(runJob(root, 'fast', { ...integration, CI_RUN_ATTEMPT: '1' })).toBe(0);
    // Attempt 1's components shard failed, and attempt 2 reruns only it: Fast's result is attempt
    // 1's, the shard's attempt 2's, both under attempt 1's Plan.
    const second = { ...integration, CI_RUN_ATTEMPT: '2' };
    expect(runJob(root, 'components', { ...second, CI_SHARD: '1' })).toBe(0);
    expect(runJob(root, 'check', second)).toBe(0);
  });
});

test('a component shard runs the specs its plan names, and only a run with component contracts asks for them', () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const head = git(root, 'rev-parse', 'HEAD');
    const work = 'tests/ui-contracts/work-board.spec.ts';
    const areas = 'ui:contracts:work,ui:contracts:sales';
    const integration = integrationAttempt(root, folder, head, {
      jobs: ['plan', 'components', 'check'],
      skips: {},
      shards: [],
      outputs: {
        ...EMPTY_OUTPUTS,
        selected_components: areas,
        component_shards: JSON.stringify([{ shard: 1, groups: areas }]),
        component_specs: JSON.stringify({ 'ui:contracts:work': [work] }),
      },
    });
    const argumentsOf = (name: string): string[] =>
      z
        .array(z.string())
        .parse(JSON.parse(readFileSync(join(integration.ENV_DUMP_DIR, `${name}.arguments.json`), 'utf8')));
    expect(runJob(root, 'components', { ...integration, CI_SHARD: '1' })).toBe(0);
    expect(argumentsOf(areas).join(' ')).toContain(`--specs ${work}`);
    for (const event of ['integration', 'pr']) {
      expect(runJob(root, 'plan', { ...integration, CI_EVENT: event, CI_BASE_SHA: head })).toBe(0);
      expect(argumentsOf('plan').includes('--component-specs'), event).toBe(event === 'integration');
    }
  });
});

test("Check fails without a scheduler report when this run's Plan is missing, or failed beside an earlier attempt's passed plan", () => {
  inFolder((folder) => {
    const root = fixture(folder);
    const variables = { CI_EVENT: 'integration', CI_PRODUCER: 'github-actions', CI_RUN_URL: RUN_URL };
    const missing = join(folder, 'missing');
    mkdirSync(missing);
    expect(runJob(root, 'check', { ...variables, CI_RESULTS_DIR: missing })).toBe(1);
    // A rerun of the same run: its Plan fails (no CI_BASE_SHA) over the plan an earlier attempt passed.
    const rerun = join(folder, 'rerun');
    const reason = 'The integration run https://ci.example/runs/1 passed this exact tree.';
    const skips = everyJobSkipped(reason);
    writePlan(root, rerun, { plan: { jobs: ['plan', 'check'], skips, shards: [], outputs: EMPTY_OUTPUTS } });
    // The earlier attempt's plan alone passes Check, so only the rerun's failed Plan can fail it.
    expect(runJob(root, 'check', { ...variables, CI_RESULTS_DIR: rerun })).toBe(0);
    expect(runJob(root, 'plan', { ...variables, CI_RESULTS_DIR: rerun })).toBe(1);
    expect(readResult(join(rerun, resultFileName('plan', null)))).toMatchObject({ status: 'failed' });
    expect(runJob(root, 'check', { ...variables, CI_RESULTS_DIR: rerun })).toBe(1);
  });
});

test("a pull request's Check needs the comparison of a converted screen, and the merge queue's Check never asks for it", () => {
  inFolder((folder) => {
    const root = fixture(folder);
    // main holds the list and this checkout, one commit on it, does not: every screen left it.
    const list = join(folder, 'list.json');
    writeFileSync(list, '["admin-kunden"]');
    const blob = git(root, 'hash-object', '-w', list);
    let tree = '';
    for (const [name, mode, type] of [
      ['unconverted-screens.json', '100644', 'blob'],
      ['drift', '040000', 'tree'],
      ['testing', '040000', 'tree'],
      ['lib', '040000', 'tree'],
    ])
      tree = execFileSync('git', ['mktree'], {
        cwd: root,
        encoding: 'utf8',
        input: `${mode} ${type} ${tree || blob}\t${name}\n`,
      }).trim();
    const base = git(root, 'commit-tree', tree, '-m', 'main');
    const head = git(root, 'commit-tree', 'HEAD^{tree}', '-p', base, '-m', 'convert');
    git(root, 'reset', '--quiet', '--soft', head);
    const bin = join(folder, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\ncat "$PULL_REQUEST"\n');
    chmodSync(join(bin, 'gh'), 0o755);
    const pull = join(folder, 'pull.json');
    const check = (event: 'pr' | 'integration', body: string): number | null => {
      writeFileSync(pull, JSON.stringify({ body }));
      const run = join(folder, event);
      const skips = everyJobSkipped('nothing selected');
      writePlan(root, run, {
        event,
        base,
        plan: { jobs: ['plan', 'check'], skips, shards: [], outputs: EMPTY_OUTPUTS },
      });
      return runJob(root, 'check', {
        CI_EVENT: event,
        CI_RESULTS_DIR: run,
        CI_PRODUCER: 'github-actions',
        CI_RUN_URL: RUN_URL,
        CI_PRS: '7',
        PULL_REQUEST: pull,
        PATH: `${bin}:${process.env.PATH}`,
      });
    };
    expect(check('pr', 'No comparison.')).toBe(1);
    expect(check('pr', `Mockup comparison: 12 elements, 0 open, at ${head}`)).toBe(0);
    expect(check('integration', 'No comparison.')).toBe(0);
  });
});

const FIXED_CLOCK = resolve(import.meta.dir, '../fixtures/fixed-clock.ts');

test('a process that preloads the fixed clock reads noon in Berlin on 26 November', () => {
  const clock = spawnSync(
    process.execPath,
    ['--preload', FIXED_CLOCK, '--eval', 'console.log(new Date().toISOString())'],
    { encoding: 'utf8' },
  );
  expect(clock.stdout.trim()).toBe('2026-11-26T11:00:00.000Z');
});

/** The midday after the 23:40 a proof acts on: the fixed clock reads noon of 26 November. */
const MOVED = ['set 2026-11-27T11:00:00.000Z', 'restore'];
test.each([
  ['a GitHub-hosted runner moves the clock first and restores it', 'github-hosted', '', MOVED],
  ['a clock that did not move is restored too', 'github-hosted', 'set', MOVED],
  // A Mac or a workstation has a clock others use.
  ['any other runner keeps its clock', 'self-hosted', '', []],
] as const)(
  "a failed shard near midnight: %s, and the result's times are real",
  (_case, runner, refusedAction, expected) => {
    inFolder((folder) => {
      const root = fixture(folder);
      // Stands in for the script that moves the kernel clock: this machine's clock never moves.
      mkdirSync(join(root, '.github/scripts'), { recursive: true });
      const calls = join(folder, 'calls');
      writeFileSync(calls, '');
      writeFileSync(
        join(root, '.github/scripts/shift-clock.sh'),
        `echo "$*" >> ${calls}\ntest "$1" != "$REFUSED_ACTION"\n`,
      );
      git(root, 'add', '--all');
      git(root, 'commit', '--quiet', '--message', 'stub');
      const run = join(folder, 'run');
      writePlan(root, run, {
        plan: {
          jobs: ['plan', 'browser', 'check'],
          skips: {},
          shards: [{ shard: 1, groups: 'golden:p1-24a' }],
          outputs: EMPTY_OUTPUTS,
        },
      });
      const code = runJob(
        root,
        'browser',
        {
          CI_EVENT: 'integration',
          CI_RESULTS_DIR: run,
          CI_PRODUCER: 'github-actions',
          CI_RUN_URL: RUN_URL,
          CI_SHARD: '1',
          // No build to serve, so the shard fails before it starts a server.
          CI_BUILD_TAR: join(folder, 'missing.tar'),
          CI_MIDNIGHT_PROOF: 'true',
          RUNNER_ENVIRONMENT: runner,
          REFUSED_ACTION: refusedAction,
        },
        { preload: FIXED_CLOCK },
      );
      expect(readFileSync(calls, 'utf8').split('\n').filter(Boolean)).toEqual([...expected]);
      expect(code).toBe(1);
      expect(readResult(join(run, resultFileName('browser', 1)))).toMatchObject({
        status: 'failed',
        startedAt: '2026-11-26T11:00:00.000Z',
        completedAt: '2026-11-26T11:00:00.000Z',
      });
    });
  },
);

test.each([
  ['main', 1],
  ['production', 1],
  ['proof-branch', 0],
] as const)('a midnight proof on %s: its Plan ends %i, and one that ships never plans', (branch, ends) => {
  inFolder((folder) => {
    const root = fixture(folder);
    const run = join(folder, 'run');
    const code = runJob(root, 'plan', {
      CI_EVENT: 'full',
      CI_FULL_REASON: 'Midnight proof run',
      CI_RESULTS_DIR: run,
      CI_PRODUCER: 'github-actions',
      CI_RUN_URL: RUN_URL,
      CI_BASE_SHA: git(root, 'rev-parse', 'HEAD'),
      CI_MIDNIGHT_PROOF: 'true',
      GITHUB_REF_NAME: branch,
    });
    const plan = readResult(join(run, 'plan.json'));
    expect([code, 'plan' in plan && plan.plan !== undefined]).toEqual([ends, ends === 0]);
  });
});
