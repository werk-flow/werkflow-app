// Rule test: only a green first-parent commit beyond production and at or beyond
// the last migration attempt can replace a red main commit.
import { beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readWorkflow } from './ci-workflow';
import { GITHUB_CURL_STUB } from './github-api-stub';
import { temporaryDirectory } from './temporary-directory';

const workflow = readWorkflow('release.yml');
const select = resolve(import.meta.dir, '../../.github/scripts/release-select.sh');
const chosen = '${{ needs.select.outputs.sha }}';
let stub = '';
let first = '';
let later = '';
let head = '';

function git(...args: string[]) {
  const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
    cwd: stub,
    encoding: 'utf8',
  });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout.trim();
}

function next(message: string) {
  git('commit', '--allow-empty', '-qm', message);
  return git('rev-parse', 'HEAD');
}

beforeEach(() => {
  stub = temporaryDirectory('release-selection-');
  writeFileSync(join(stub, 'curl'), GITHUB_CURL_STUB);
  chmodSync(join(stub, 'curl'), 0o755);
  git('init', '-qb', 'main');
  git('update-ref', 'refs/remotes/origin/production', next('production'));
  git('tag', 'prod-migrations-attempt', 'origin/production');
  first = next('first');
  later = next('later');
  head = next('candidate');
});

function indexRuns(...runs: [string, string][]) {
  const workflow_runs = runs.map(([head_sha, conclusion], i) => {
    const id = i + 1;
    const job = {
      name: 'Full run / Check',
      id,
      run_attempt: 1,
      head_sha,
      html_url: `https://github.test/${id}`,
      status: conclusion === 'pending' ? 'queued' : 'completed',
      conclusion,
      completed_at: `2026-12-01T10:00:0${i}Z`,
    };
    writeFileSync(join(stub, `jobs-${id}.json`), JSON.stringify({ total_count: 1, jobs: [job] }));
    return {
      id,
      head_sha,
      head_branch: 'main',
      path: '.github/workflows/nightly.yml',
      event: 'workflow_dispatch',
    };
  });
  writeFileSync(
    join(stub, 'nightly.json'),
    JSON.stringify({ total_count: workflow_runs.length, workflow_runs }),
  );
}

function choose(env: Record<string, string> = {}) {
  const output = join(stub, 'output');
  writeFileSync(output, '');
  writeFileSync(join(stub, 'curl.log'), '');
  const result = spawnSync('bash', [select], {
    cwd: stub,
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      GITHUB_OUTPUT: output,
      GITHUB_RUN_ID: '74',
      FULL_RESULT: 'failure',
      MODE: 'scheduled',
      VERIFIED: 'false',
      RED_RUN: '',
      ...env,
    },
  });
  return {
    status: result.status,
    log: result.stdout + result.stderr,
    output: readFileSync(output, 'utf8').trim(),
    calls: readFileSync(join(stub, 'curl.log'), 'utf8').trim().split('\n').filter(Boolean),
  };
}

test('green at dispatch or in the release itself selects the starting commit even after main moves', () => {
  next('after dispatch');
  git('checkout', '-q', head);
  for (const env of [
    { FULL_RESULT: 'success' },
    { FULL_RESULT: 'success', MODE: 'manual' },
    { FULL_RESULT: 'skipped', VERIFIED: 'true' },
  ] as const) {
    expect(choose(env)).toMatchObject({ status: 0, output: `sha=${head}`, calls: [] });
  }
});

test('both kinds of red select by first-parent order, excluding side branches and later main', () => {
  git('switch', '-qc', 'other', first);
  const side = next('side');
  git('switch', '-q', 'main');
  git('merge', '--no-ff', '-qm', 'merge', side);
  const merge = git('rev-parse', 'HEAD');
  const moved = next('after dispatch');
  git('checkout', '-q', merge);
  indexRuns([later, 'success'], [first, 'success'], [side, 'success'], [moved, 'success']);
  for (const env of [
    { FULL_RESULT: 'failure' },
    { FULL_RESULT: 'cancelled' },
    { FULL_RESULT: 'skipped', RED_RUN: '32' },
    { FULL_RESULT: 'skipped', RED_RUN: '32', MODE: 'dry-run' },
  ] as const) {
    const result = choose(env);
    expect(result.status, result.log).toBe(0);
    expect(result.output).toBe(`sha=${later}`);
    expect(result.calls).toHaveLength(4);
  }
});

test.each(['failure', 'cancelled', 'pending'])(
  'a later %s defeats a green check even when its run is listed last',
  (state) => {
    indexRuns([first, 'success'], [later, 'success'], [later, state]);
    expect(choose().output).toBe(`sha=${first}`);
  },
);

test('the migration attempt is eligible but an earlier green is held and names the red run', () => {
  git('tag', '-f', 'prod-migrations-attempt', later);
  indexRuns([first, 'success'], [git('rev-parse', 'origin/production'), 'success']);
  const held = choose();
  expect(held.status, held.log).toBe(0);
  expect(held.output).toStartWith('reason=Nothing green was newer than production');
  expect(held.output).toContain('/actions/runs/74');
  expect(choose({ FULL_RESULT: 'skipped', RED_RUN: '32' }).output).toContain('/actions/runs/32');
  indexRuns([first, 'success'], [later, 'success']);
  expect(choose().output).toBe(`sha=${later}`);
});

test('manual red and an unverified skipped suite never select a commit', () => {
  indexRuns([first, 'success']);
  for (const env of [
    { MODE: 'manual' },
    { MODE: 'manual', FULL_RESULT: 'cancelled' },
    { FULL_RESULT: 'skipped' },
  ] as const) {
    expect(choose(env)).toMatchObject({ status: 1, output: '', calls: [] });
  }
});

test('unreadable index or malformed evidence never falls through to an older pass', () => {
  indexRuns([first, 'success'], [later, 'success']);
  writeFileSync(join(stub, 'jobs-2.json'), '{"total_count":1,"jobs":[{}]}');
  expect(choose()).toMatchObject({ status: 1, output: '' });
  writeFileSync(join(stub, 'release.json'), '{"total_count":1,"workflow_runs":[{}]}');
  expect(choose().output).toBe('');
  writeFileSync(join(stub, 'github-status'), '502');
  const refused = choose();
  expect(refused.status).not.toBe(0);
  expect(refused.output).toBe('');
});

test('only selection can rescue a failed suite, and all later jobs use the selected source or deployment', () => {
  expect(workflow.at('jobs', 'select', 'needs')).toEqual(['candidate', 'full']);
  expect(workflow.text('jobs', 'select', 'if')).toContain(
    "!cancelled() && needs.candidate.result == 'success'",
  );
  expect(workflow.text('jobs', 'select', 'if')).toContain(
    "needs.candidate.outputs.release == 'true' || needs.candidate.outputs.red_run != ''",
  );
  expect(workflow.at('jobs', 'select', 'permissions')).toEqual({ contents: 'read', actions: 'read' });
  for (const job of ['dev', 'audit', 'release']) {
    expect(workflow.text('jobs', job, 'if')).toContain(
      "!cancelled() && needs.select.result == 'success' && needs.select.outputs.sha != ''",
    );
    expect(workflow.at('jobs', job, 'steps', job === 'release' ? 1 : 0, 'with', 'ref')).toBe(chosen);
  }
  expect(workflow.text('jobs', 'release', 'if')).toContain(
    "!inputs.dry_run && needs.dev.result == 'success' && needs.audit.result == 'success'",
  );
  for (const name of ['Record the migration attempt', 'Advance production', 'Promote the production build'])
    expect(workflow.step('release', name).env).toMatchObject({ SHA: chosen });
  expect(workflow.step('release', "Use the release workflow's scripts").run).toBe(
    'git restore --source="$GITHUB_SHA" -- .github/scripts',
  );
  expect(workflow.step('smoke', 'Smoke-check production without reading its data').env).toMatchObject({
    DEPLOYMENT: '${{ needs.release.outputs.deployment }}',
  });
  expect(workflow.step('alert', 'Close the rollback this release ended').env).toMatchObject({ SHA: chosen });
});

test('a renamed or removed fallback function stops the release before the migration attempt', () => {
  const name = 'Check fallback function names';
  const script = '.github/scripts/deploy-edge-functions.sh';
  mkdirSync(join(stub, '.github/scripts'), { recursive: true });
  copyFileSync(resolve(import.meta.dir, '../..', script), join(stub, script));
  for (const folder of ['health', '_shared'])
    mkdirSync(join(stub, 'supabase/functions', folder), { recursive: true });
  const steps = JSON.stringify(workflow.at('jobs', 'release', 'steps'));
  expect(steps.indexOf(name)).toBeGreaterThan(steps.indexOf("Use the release workflow's scripts"));
  expect(steps.indexOf(name)).toBeLessThan(steps.indexOf('Record the migration attempt'));
  expect(workflow.step('release', name).if).toBe('needs.select.outputs.sha != github.sha');
  const check = () => workflow.runStep('release', name, { cwd: stub, env: { PATH: '/usr/bin:/bin' } });
  expect(check().passed).toBe(true);
  mkdirSync(join(stub, 'supabase/functions/previous-name'));
  const renamed = check();
  expect(renamed.passed).toBe(false);
  expect(renamed.output).toContain('previous-name');
});

test('only a fallback can omit functions added after the selected commit', () => {
  const name = 'Deploy the edge functions to PROD';
  mkdirSync(join(stub, '.github/scripts'), { recursive: true });
  writeFileSync(join(stub, '.github/scripts/deploy-edge-functions.sh'), 'echo "mode=${2:-strict}"');
  const deploy = (SHA: string) =>
    workflow.runStep('release', name, { cwd: stub, env: { SHA, GITHUB_SHA: head } });
  expect(deploy(head)).toEqual({ passed: true, output: 'mode=strict\n' });
  expect(deploy(later)).toEqual({ passed: true, output: 'mode=--present-only\n' });
  expect(workflow.step('release', name).env).toMatchObject({ SHA: chosen });
});

test('rollback reads the selected migration attempt even when the run started on a newer commit', () => {
  git('remote', 'add', 'origin', stub);
  git('tag', '-f', 'prod-migrations-attempt', later);
  const output = join(stub, 'output');
  const applied = () =>
    spawnSync('bash', [resolve(import.meta.dir, '../../.github/scripts/prod-migrations-commit.sh')], {
      cwd: stub,
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: `${stub}:${process.env.PATH}`,
        GITHUB_OUTPUT: output,
        GH_REPO: 'owner/repo',
      },
    });
  const result = applied();
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(output, 'utf8').trim()).toBe(`applied=${later}`);
  git('tag', '-d', 'prod-migrations-attempt');
  writeFileSync(join(stub, 'gh'), '#!/usr/bin/env bash\nexit 0\n');
  chmodSync(join(stub, 'gh'), 0o755);
  expect(applied().status).not.toBe(0);
});
