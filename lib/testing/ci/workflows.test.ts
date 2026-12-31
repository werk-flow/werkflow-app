// What starts each GitHub workflow and which jobs it has. A trigger or a job removed by accident
// fails here, before a check silently stops running.
// check:changed scans .github/workflows/*.{yml,yaml} .github/scripts/*.sh .github/actions/*/action.yml
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { readWorkflow, WORKFLOWS_FOLDER } from '../ci-workflow';
import { COMPARISON_FOLDER } from '../runner/screen-comparison-run';
import { temporaryDirectory } from '../temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../../..');

/** An event without filters; the inputs of a dispatch or a call are that workflow's own matter. */
const ANY = 'any';
const completed = (workflow: string, ...branches: string[]) => ({
  workflow_run: { workflows: [workflow], types: ['completed'], ...(branches.length > 0 && { branches }) },
});

/**
 * Every workflow with its events and jobs. nightly.yml, release.yml and main-full-run.yml have no
 * cron: the ci-alert Edge Function's timer dispatches them (lib/testing/ci-schedule.test.ts).
 */
const WORKFLOWS: Readonly<Record<string, { on: Record<string, unknown>; jobs: readonly string[] }>> = {
  'ci.yml': {
    on: {
      pull_request: { types: ['opened', 'synchronize'] },
      merge_group: { types: ['checks_requested'] },
      push: { branches: ['main'] },
      workflow_call: ANY,
      workflow_dispatch: ANY,
    },
    jobs: [
      'plan',
      'lint',
      'fast',
      'components',
      'invoices',
      'android',
      'sql',
      'browser',
      'stop-components',
      'stop-sql',
      'stop-android',
      'stop-invoices',
      'check',
    ],
  },
  'date-lookahead.yml': {
    on: { workflow_dispatch: ANY },
    jobs: ['plan', 'build', 'leg', 'dependencies', 'alert'],
  },
  'dependency-advisories.yml': { on: { workflow_call: ANY }, jobs: ['audit', 'alert'] },
  'health.yml': {
    on: { schedule: [{ cron: '0 5 * * 1' }], workflow_dispatch: ANY },
    jobs: ['repository', 'ci-queue', 'production', 'report'],
  },
  'list-growth.yml': { on: { pull_request: { types: ['labeled', 'unlabeled'] } }, jobs: ['rerun'] },
  'main-full-run.yml': { on: { workflow_dispatch: ANY }, jobs: ['decide', 'full', 'alert'] },
  'main-green-notice.yml': { on: completed('CI', 'main'), jobs: ['notice'] },
  'merge-queue-cleanup.yml': {
    on: {
      workflow_run: { workflows: ['CI'], types: ['requested'], branches: ['gh-readonly-queue/**'] },
    },
    jobs: ['cleanup'],
  },
  'merge-queue-notice.yml': { on: completed('CI', 'gh-readonly-queue/**'), jobs: ['notice'] },
  'mobile.yml': { on: { workflow_call: ANY }, jobs: ['parts', 'android', 'ios', 'ios-device'] },
  'mustang-cache.yml': { on: { push: { branches: ['main'] }, workflow_dispatch: ANY }, jobs: ['seed'] },
  'native-change-label.yml': { on: completed('Native fingerprint'), jobs: ['label'] },
  'native-fingerprint.yml': {
    on: { pull_request: { types: ['opened', 'synchronize', 'reopened'] } },
    jobs: ['scope', 'fingerprint', 'result'],
  },
  'nightly.yml': {
    on: { workflow_dispatch: ANY },
    jobs: ['decide', 'full', 'quarantine', 'mobile', 'updates', 'dependencies', 'staging', 'proof', 'alert'],
  },
  'phone-apk.yml': { on: { workflow_dispatch: ANY }, jobs: ['build', 'sign'] },
  'phone-store.yml': { on: { workflow_dispatch: ANY }, jobs: ['build'] },
  'phone-update-proof.yml': { on: { workflow_call: ANY, workflow_dispatch: ANY }, jobs: ['updates'] },
  'phone-update.yml': {
    on: { workflow_call: ANY, workflow_dispatch: ANY },
    jobs: ['export', 'publish', 'alert'],
  },
  'pr-screenshots.yml': { on: { pull_request: { types: ['closed'] } }, jobs: ['delete'] },
  'prod-inspect.yml': {
    on: { schedule: [{ cron: '0 6 * * *' }], workflow_dispatch: ANY },
    jobs: ['inspect', 'auth', 'report'],
  },
  'prod-watch.yml': {
    on: { schedule: [{ cron: '*/10 * * * *' }], workflow_dispatch: ANY },
    jobs: ['watch'],
  },
  'production-alert.yml': { on: { workflow_dispatch: ANY }, jobs: ['alert'] },
  'release.yml': {
    on: { workflow_dispatch: ANY },
    jobs: ['candidate', 'full', 'select', 'dev', 'audit', 'release', 'smoke', 'proof', 'alert'],
  },
  'retarget-notice.yml': { on: { pull_request: { types: ['edited'] } }, jobs: ['notice'] },
  'rollback.yml': { on: { workflow_dispatch: ANY }, jobs: ['plan', 'rollback', 'alert'] },
  'rulesets.yml': {
    on: { schedule: [{ cron: '20 6 * * *' }], workflow_dispatch: ANY },
    jobs: ['watch'],
  },
  'staging.yml': {
    on: { push: { branches: ['main'] }, workflow_dispatch: ANY },
    jobs: ['migrate', 'budget', 'deploy', 'phone', 'security', 'alert'],
  },
};

const recordSchema = z.record(z.string(), z.unknown());
const INPUT_EVENTS: readonly string[] = ['workflow_call', 'workflow_dispatch'];

test('each workflow has exactly its listed events and jobs', () => {
  const actual: typeof WORKFLOWS = Object.fromEntries(
    readdirSync(join(repositoryRoot, WORKFLOWS_FOLDER)).map((file) => {
      const workflow = readWorkflow(file);
      const events = Object.entries(recordSchema.parse(workflow.at('on')));
      return [
        file,
        {
          on: Object.fromEntries(
            events.map(([event, filters]) => [event, INPUT_EVENTS.includes(event) ? ANY : (filters ?? ANY)]),
          ),
          jobs: Object.keys(recordSchema.parse(workflow.at('jobs'))),
        },
      ];
    }),
  );
  expect(actual).toEqual(WORKFLOWS);
});

test('closing PR 12 removes only its assets from both releases and reports GitHub errors', () => {
  const workflow = readWorkflow('pr-screenshots.yml');
  const name = workflow.text('jobs', 'delete', 'steps', 0, 'name');
  const stub = temporaryDirectory('pr-screenshots-');
  writeFileSync(
    join(stub, 'gh'),
    `#!/usr/bin/env bash
if [[ $1 == "$FAIL" ]]; then echo 'gh: Bad Gateway (HTTP 502)' >&2; exit 1; fi
if [[ $2 == delete-asset ]]; then echo "$3 $4" >> "$RUNNER_TEMP/deleted"; exit 0; fi
[[ $1 == api && $2 == repos/{owner}/{repo}/releases/tags/* ]] || exit 1
if [[ $2 == */"$MISSING" ]]; then echo 'gh: Not Found (HTTP 404)' >&2; exit 1; fi
jq -r "$4" <<< '{"assets":[{"name":"pr12-site.png"},{"name":"pr123-site.png"}]}'
`,
    { mode: 0o755 },
  );
  const run = (extra: Record<string, string> = {}) =>
    workflow.runStep('delete', name, {
      env: { PATH: `${stub}:${process.env.PATH}`, RUNNER_TEMP: stub, PR: '12', ...extra },
    });
  expect(run().passed).toBe(true);
  expect(readFileSync(join(stub, 'deleted'), 'utf8').trim().split('\n').sort()).toEqual([
    'pr-screenshots pr12-site.png',
    'pr-screenshots-2 pr12-site.png',
  ]);
  writeFileSync(join(stub, 'deleted'), '');
  expect(run({ MISSING: 'pr-screenshots-2' }).passed).toBe(true);
  expect(readFileSync(join(stub, 'deleted'), 'utf8')).toBe('pr-screenshots pr12-site.png\n');
  expect(run({ PR: '42', FAIL: 'release' }).passed).toBe(true);
  expect(run({ FAIL: 'api' }).passed).toBe(false);
  expect(run({ FAIL: 'release' }).passed).toBe(false);
});

test('every workflow that calls the CI asks for the full tier', () => {
  const calls = Object.keys(WORKFLOWS).flatMap((file) =>
    Object.entries(recordSchema.parse(readWorkflow(file).at('jobs'))).flatMap(([job, value]) => {
      const { uses, with: inputs } = recordSchema.parse(value);
      return uses === `./${WORKFLOWS_FOLDER}/ci.yml`
        ? [{ call: `${file}#${job}`, full: recordSchema.parse(inputs).full }]
        : [];
    }),
  );
  expect(calls.map(({ call }) => call)).toEqual([
    'main-full-run.yml#full',
    'nightly.yml#full',
    'release.yml#full',
  ]);
  for (const { call, full } of calls) expect(full, call).toMatch(/\S/);
});

// GitHub now and then leaves a fetch of the whole history unanswered until the job's limit, which
// failed main, threw pull requests out of the merge queue (#1791) and failed the look-ahead (#1471).
test('every checkout of the whole history has a time limit and one fresh try', () => {
  const jobSchema = z.object({ 'timeout-minutes': z.number().optional(), steps: z.array(recordSchema) });
  const historySchema = z.object({
    uses: z.string(),
    with: z.looseObject({ 'fetch-depth': z.union([z.literal(0), z.literal('0')]) }),
  });
  const isWhole = (step: unknown) => historySchema.safeParse(step).success;
  const whole = Object.keys(WORKFLOWS).flatMap((file) =>
    Object.entries(recordSchema.parse(readWorkflow(file).at('jobs'))).flatMap(([job, value]) => {
      // A job that calls another workflow has no steps.
      if (!('steps' in recordSchema.parse(value))) return [];
      const { steps, 'timeout-minutes': limit } = jobSchema.parse(value);
      const first = steps.findIndex(isWhole);
      return first === -1 ? [] : [{ name: `${file}#${job}`, limit, steps, first }];
    }),
  );
  // The first try comes before every step that needs the files.
  expect(whole.map(({ name, first }) => `${name} ${first}`)).toEqual([
    'ci.yml#plan 0',
    'ci.yml#fast 0',
    'ci.yml#check 0',
    'date-lookahead.yml#build 0',
    'date-lookahead.yml#leg 1',
    'main-full-run.yml#decide 0',
    'phone-store.yml#build 1',
    'phone-update.yml#export 0',
    'release.yml#candidate 0',
    'release.yml#select 0',
    'release.yml#release 1',
    'rollback.yml#plan 0',
    'rollback.yml#rollback 0',
  ]);
  const cutOff = "steps.checkout.outcome != 'success'";
  for (const { name, limit, steps, first } of whole) {
    const { uses, with: inputs } = historySchema.parse(steps[first]);
    // Both tries fit into the job's own limit.
    if (limit === undefined) throw new Error(`${name} has no time limit`);
    const fresh = limit > 6 ? 4 : 2;
    expect(2 + fresh, name).toBeLessThan(limit);
    // A job that must not keep the token also removes the one a cut-off try left behind.
    const cleanup =
      String(inputs['persist-credentials']) === 'false'
        ? [{ if: cutOff, run: 'rm -f "$RUNNER_TEMP"/git-credentials-*.config' }]
        : [];
    const pair = [
      { id: 'checkout', uses, with: inputs, 'timeout-minutes': 2, 'continue-on-error': true },
      ...cleanup,
      { if: cutOff, uses, with: inputs, 'timeout-minutes': fresh },
    ];
    expect(steps.slice(first, first + pair.length), name).toEqual(pair);
    expect(steps.filter(isWhole), name).toHaveLength(2);
  }
});

test('component shards get one fresh shallow checkout only if the first fails, and both are bounded', () => {
  const ci = readWorkflow('ci.yml');
  const steps = z.array(recordSchema).parse(ci.at('jobs', 'components', 'steps'));
  const uses = ci.text('jobs', 'components', 'steps', 0, 'uses');
  expect(uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
  expect(steps.slice(0, 2)).toEqual([
    { id: 'checkout', uses, 'timeout-minutes': 2, 'continue-on-error': true },
    { if: "steps.checkout.outcome != 'success'", uses, 'timeout-minutes': 4 },
  ]);
  expect(steps.filter((step) => String(step.uses).startsWith('actions/checkout@'))).toHaveLength(2);
  expect(ci.at('jobs', 'components', 'continue-on-error')).toBeUndefined();
});

/** Each check of health.yml by its job; a keyed one must read a secret, or it passes without a login. */
const HEALTH_CHECKS: Readonly<Record<string, { job: string; keyed: boolean }>> = {
  'supabase-access-token-dev': { job: 'repository', keyed: true },
  'supabase-access-token-prod': { job: 'repository', keyed: true },
  'dev-database-url': { job: 'repository', keyed: true },
  'supabase-dev-read-token': { job: 'repository', keyed: true },
  'vercel-token': { job: 'repository', keyed: true },
  'vercel-build-step': { job: 'repository', keyed: true },
  'pr-asset-branches': { job: 'repository', keyed: false },
  'staging-door': { job: 'repository', keyed: false },
  'sibling-repositories-token': { job: 'repository', keyed: true },
  'app-staging': { job: 'repository', keyed: true },
  'app-production': { job: 'repository', keyed: true },
  'supabase-function-dev': { job: 'repository', keyed: true },
  'supabase-function-prod': { job: 'repository', keyed: true },
  'ci-queue': { job: 'ci-queue', keyed: false },
  'prod-watch-vercel-token': { job: 'production', keyed: true },
  'prod-database-url': { job: 'production', keyed: true },
  'production-deploy-key': { job: 'production', keyed: true },
};

/** The secrets that a job or a step maps into its environment. */
const secretNames = (env: unknown): string[] =>
  Object.entries(z.record(z.string(), z.string()).optional().default({}).parse(env)).flatMap(
    ([name, value]) => (value.includes('secrets.') ? [name] : []),
  );

const stepSchema = z.object({
  id: z.string().optional(),
  run: z.string().optional(),
  env: z.unknown().optional(),
});

test('each health check can be proven, runs in its job, and reads a secret when it checks one', () => {
  const health = readWorkflow('health.yml');
  // A proof run breaks one check by its id.
  const options = z
    .array(z.string())
    .parse(health.at('on', 'workflow_dispatch', 'inputs', 'break_check', 'options'));
  expect(options.filter((id) => id !== 'none').toSorted()).toEqual(Object.keys(HEALTH_CHECKS).toSorted());
  for (const [id, { job, keyed }] of Object.entries(HEALTH_CHECKS)) {
    const step = z
      .array(stepSchema)
      .parse(health.at('jobs', job, 'steps'))
      .find((candidate) => candidate.id === id || candidate.run?.includes(`.github/scripts/${id}.sh`));
    if (!step?.run) throw new Error(`health.yml#${job} has no step of ${id}.`);
    const script = /\.github\/scripts\/[\w-]+\.sh/.exec(step.run)?.[0];
    const reads = `${step.run}\n${script ? readFileSync(join(repositoryRoot, script), 'utf8') : ''}`;
    const secrets = [...secretNames(health.at('jobs', job, 'env')), ...secretNames(step.env)];
    expect(
      secrets.some((secret) => new RegExp(`\\b${secret}\\b`).test(reads)),
      `${id} reads a secret`,
    ).toBe(keyed);
  }
});

test("the queue's health check reads the runs of the CI workflow", () => {
  expect(readFileSync(join(repositoryRoot, '.github/scripts/ci-queue.sh'), 'utf8')).toContain(
    'actions/workflows/ci.yml/runs',
  );
});

/** Every value of `path` that a step of this workflow or action gives to upload-artifact. */
function uploadedPaths(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const step = uploadStep.safeParse(value);
  return step.success ? [step.data.with.path] : Object.values(value).flatMap(uploadedPaths);
}
const uploadStep = z.object({
  uses: z.string().startsWith('actions/upload-artifact@'),
  with: z.object({ path: z.string() }),
});

/** Whether upload-artifact takes the file: a pattern takes a folder with all in it, and the last match decides. */
function uploads(paths: string, file: string): boolean {
  const parts = file.split('/');
  const candidates = ['.', ...parts.map((_part, index) => parts.slice(0, index + 1).join('/'))];
  return paths.split('\n').reduce((taken, line) => {
    const [, excludes, written = ''] = /^(!?)(.*)$/.exec(line.trim()) ?? [];
    const pattern = written
      .replace(/^\$\{\{\s*github\.workspace\s*\}\}/, '.')
      .replace(/^\.\/+(?=.)/, '')
      .replace(/\/+$/, '');
    const glob = new Bun.Glob(pattern);
    return pattern && candidates.some((candidate) => glob.match(candidate)) ? !excludes : taken;
  }, false);
}

const PRIVATE_FILES = [
  'comparison.md',
  'contact-sheet.html',
  'contact-sheet.png',
  'design-kunden-1280-light.png',
].map((file) => `${COMPARISON_FOLDER}/admin-kunden-1/${file}`);

test.each([
  ['.agent-logs/**', true],
  ['.agent-logs/*', true],
  ['./.agent-logs/screen-*/', true],
  ['${{ github.workspace }}/', true],
  ['**/*.{md,html,png}', true],
  ['.agent-logs/\n!.agent-logs/screen-comparison/', false],
  ['.agent-logs/**\n!.agent-logs/screen-comparison/**', false],
  ['!.agent-logs/screen-comparison/\n.agent-logs/', true],
  ['.agent-logs/playwright-runs/**', false],
  ['${{ runner.temp }}/build.tar', false],
])('an upload of %j takes the private designs: %p', (paths, taken) => {
  expect(PRIVATE_FILES.map((file) => uploads(paths, file))).toEqual(PRIVATE_FILES.map(() => taken));
});

test('no artifact takes the private designs of a screen comparison', () => {
  const files = [
    ...readdirSync(join(repositoryRoot, WORKFLOWS_FOLDER)).map((name) => `${WORKFLOWS_FOLDER}/${name}`),
    ...readdirSync(join(repositoryRoot, '.github/actions')).map(
      (name) => `.github/actions/${name}/action.yml`,
    ),
  ];
  const paths = files.flatMap((file) =>
    uploadedPaths(Bun.YAML.parse(readFileSync(join(repositoryRoot, file), 'utf8'))),
  );
  expect(
    paths.filter((path) => uploads(path, '.agent-logs/playwright-runs/a-run/manifest.json')),
  ).toHaveLength(1);
  expect(paths.filter((path) => PRIVATE_FILES.some((file) => uploads(path, file)))).toEqual([]);
});
