// After migration, staging.yml compares the staging schema with the security rules, on
// main only, with a token that can only read, without an install, and without holding back the deploy
// (docs/technical/security.md, "Verify your work"). A red staging run opens an alert.
// check:changed scans lib/{realtime,security,supabase}/** lib/testing/spec-support/** scripts/** package.json tsconfig.json bunfig.toml
import { beforeAll, expect, test } from 'bun:test';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { readWorkflow, WORKFLOWS_FOLDER } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const staging = readWorkflow('staging.yml');
const repositoryRoot = resolve(import.meta.dir, '../..');
const CHECK = 'Check the staging schema against the security rules';
const TOKEN = 'synthetic-read-token';

test('it runs after the migration, on main only, and the deploy never waits for it', () => {
  expect(Object.keys(Object(staging.at('on')))).toEqual(['push', 'workflow_dispatch']);
  expect(staging.at('on', 'push')).toEqual({ branches: ['main'] });
  expect(staging.at('jobs', 'migrate', 'if')).toBe("github.ref == 'refs/heads/main'");
  // A condition of its own could run it although `migrate` was skipped, off main.
  expect(staging.at('jobs', 'security', 'needs')).toBe('migrate');
  expect(staging.at('jobs', 'security', 'if')).toBeUndefined();
  expect(staging.at('jobs', 'deploy', 'needs')).toEqual(['migrate', 'budget']);
});

test('only a dispatch builds the staging app after a successful migration', () => {
  // Without the budget job's output, on every push, the deploy is skipped (staging-budget.test.ts).
  expect(staging.at('jobs', 'budget', 'if')).toBe("github.event_name == 'workflow_dispatch'");
  expect(staging.at('jobs', 'deploy', 'if')).toBe("needs.budget.outputs.build == 'true'");
  expect(staging.at('jobs', 'deploy', 'name')).toBe('Deploy staging');
  expect(staging.step('deploy', 'Deploy this commit to staging').run).toBe(
    'bash .github/scripts/staging-deploy.sh "$GITHUB_SHA"',
  );
});

test('a merge queues behind a waiting deploy and staging migrations never overlap', () => {
  expect(staging.at('concurrency')).toEqual({ group: 'staging', queue: 'max' });
});

test('a problem turns the job red', () => {
  expect(staging.at('jobs', 'security', 'continue-on-error')).toBeUndefined();
  expect(staging.step('security', CHECK)['continue-on-error']).toBeUndefined();
  // --no-install: an import that needs a package fails here, instead of Bun fetching it beside the token.
  expect(staging.step('security', CHECK).run).toBe('bun --no-install scripts/check-staging-security.ts');
});

test('the job holds one secret, the read-only staging token, in the environment of the check alone', () => {
  expect(staging.step('security', CHECK).env).toEqual({
    SUPABASE_DEV_READ_TOKEN: '${{ secrets.SUPABASE_DEV_READ_TOKEN }}',
  });
  expect(JSON.stringify(staging.at('jobs', 'security')).match(/secrets\./g)).toHaveLength(1);
  expect(staging.at('jobs', 'security', 'permissions')).toBeUndefined();
  expect(staging.at('permissions')).toEqual({ contents: 'read' });
  expect(staging.at('jobs', 'security', 'steps', 0, 'with')).toMatchObject({ 'persist-credentials': false });
  const workflow = readFileSync(join(repositoryRoot, WORKFLOWS_FOLDER, 'staging.yml'), 'utf8');
  expect(workflow.match(/secrets\.SUPABASE_DEV_READ_TOKEN/g)).toHaveLength(1);
});

test('the staging backend alert reports only migration and security results, never a cancelled run or off main', () => {
  expect(staging.at('jobs', 'alert', 'needs')).toEqual(['migrate', 'budget', 'deploy', 'security']);
  // Without a status function, a failed or skipped need would skip the report.
  expect(staging.at('jobs', 'alert', 'if')).toBe("${{ !cancelled() && github.ref == 'refs/heads/main' }}");
  const report = staging.step('alert', 'Open, update or close the alert issue');
  expect(report.if).toBeUndefined();
  expect(report.run).toBe('bash .github/scripts/alert-issue.sh run "$TITLE" "$RESULTS"');
  expect(report.env).toMatchObject({
    GH_TOKEN: '${{ github.token }}',
    GH_REPO: '${{ github.repository }}',
    TITLE: 'CI alert: staging',
    RESULTS: '${{ needs.migrate.result }} ${{ needs.security.result }}',
  });
});

test('only a dispatch that ran the deploy can open or close its alert', () => {
  const report = staging.step('alert', 'Report the staging deploy');
  expect(report.if).toBe(
    "${{ !cancelled() && github.event_name == 'workflow_dispatch' && needs.deploy.result != 'skipped' }}",
  );
  expect(report.run).toBe('bash .github/scripts/alert-issue.sh run "$TITLE" "$RESULTS"');
  expect(report.env).toEqual({
    GH_TOKEN: '${{ github.token }}',
    GH_REPO: '${{ github.repository }}',
    TITLE: 'CI alert: staging deploy',
    RESULTS: '${{ needs.deploy.result }}',
  });
});

test('only the report may write issues and read runs, and it holds no secret', () => {
  expect(staging.at('jobs', 'alert', 'permissions')).toEqual({
    actions: 'read',
    contents: 'read',
    issues: 'write',
  });
  expect(JSON.stringify(staging.at('jobs', 'alert'))).not.toContain('secrets.');
  for (const job of ['migrate', 'budget', 'deploy', 'security'])
    expect(staging.at('jobs', job, 'permissions'), job).toBeUndefined();
  expect(Object.keys(Object(staging.at('jobs')))).toEqual([
    'migrate',
    'budget',
    'deploy',
    'phone',
    'security',
    'alert',
  ]);
  const phone = readWorkflow('phone-update.yml');
  expect(staging.at('jobs', 'phone', 'uses')).toBe('./.github/workflows/phone-update.yml');
  expect(staging.at('jobs', 'phone', 'permissions')).toEqual(staging.at('jobs', 'alert', 'permissions'));
  expect(phone.at('jobs', 'alert', 'permissions')).toEqual(staging.at('jobs', 'alert', 'permissions'));
  expect(JSON.stringify(phone.at('jobs', 'alert'))).not.toContain('secrets.');
  for (const job of ['export', 'publish'])
    expect(phone.at('jobs', job, 'permissions')).toEqual({ contents: 'read' });
});

// The check itself, run as the job runs it: a copy of its sparse checkout, no dependency installed.
// A preload answers for staging. No request leaves this machine.
let checkout = '';
let preload = '';

beforeAll(() => {
  const folder = temporaryDirectory('staging-security-');
  checkout = join(folder, 'checkout');
  const sparse = staging.text('jobs', 'security', 'steps', 0, 'with', 'sparse-checkout').trim().split('\n');
  for (const path of [...sparse, 'package.json', 'tsconfig.json', 'bunfig.toml'])
    cpSync(join(repositoryRoot, path), join(checkout, path), { recursive: true });
  preload = join(folder, 'staging.ts');
  writeFileSync(
    preload,
    `globalThis.fetch = async (url, init) => {
  if (!String(url).endsWith('/projects/mbkkzuqjbdvzelqvuzcn/database/query/read-only')) throw new Error('foreign address');
  if (init.headers.Authorization !== 'Bearer ${TOKEN}') return new Response('', { status: 401 });
  return new Response(process.env.STUB_BODY, { status: Number(process.env.STUB_STATUS) });
};
`,
  );
});

function runCheck(status: number, body: string, token = TOKEN) {
  const run = Bun.spawnSync(
    [
      process.execPath,
      '--no-env-file',
      '--no-install',
      '--preload',
      preload,
      'scripts/check-staging-security.ts',
    ],
    {
      cwd: checkout,
      env: {
        NODE_ENV: 'test',
        PATH: process.env.PATH,
        SUPABASE_DEV_READ_TOKEN: token,
        STUB_STATUS: String(status),
        STUB_BODY: body,
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  return { exitCode: run.exitCode, output: `${run.stdout}${run.stderr}` };
}

test('a schema that follows the rules passes, from the sparse checkout without an install', () => {
  expect(runCheck(201, '[]')).toEqual({
    exitCode: 0,
    output: "Staging's live schema follows the security rules.\n",
  });
  expect(existsSync(join(checkout, 'node_modules'))).toBe(false);
});

test('each problem is named and fails the job', () => {
  const problems = [
    { problem: 'public.unsafe: client function grant' },
    { problem: 'jobs: client table write grant' },
  ];
  expect(runCheck(201, JSON.stringify(problems))).toEqual({
    exitCode: 1,
    output:
      '::error title=Staging security::public.unsafe: client function grant\n' +
      '::error title=Staging security::jobs: client table write grant\n',
  });
});

test('a check that could not finish is unverified, fails the job and prints no answer or token', () => {
  const unverified = (reason: string) => ({
    exitCode: 1,
    output: `::error title=Staging security::Unverified: ${reason}\n`,
  });
  expect(runCheck(201, '[]', '')).toEqual(unverified('SUPABASE_DEV_READ_TOKEN is not set.'));
  expect(runCheck(201, '[]', 'expired-token')).toEqual(
    unverified('Staging security metadata query returned HTTP 401.'),
  );
  expect(runCheck(503, 'provider body')).toEqual(
    unverified('Staging security metadata query returned HTTP 503.'),
  );
  expect(runCheck(201, 'provider body')).toEqual(
    unverified('Staging security metadata query got no answer (SyntaxError).'),
  );
  expect(runCheck(201, '{"message":"provider body"}')).toEqual(
    unverified('Staging security metadata query returned no list of problems.'),
  );
});
