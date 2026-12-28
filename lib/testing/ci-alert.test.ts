// check:changed scans .github/workflows/* .github/scripts/*
import { beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from './temporary-directory';
import { readWorkflow, WORKFLOWS_FOLDER } from './ci-workflow';
import { GITHUB_CURL_STUB } from './github-api-stub';

const repositoryRoot = resolve(import.meta.dir, '../..');
const alertScript = join(repositoryRoot, '.github/scripts/alert-issue.sh');
const candidateScript = join(repositoryRoot, '.github/scripts/release-candidate.sh');
const TITLE = 'CI alert: nightly';
const RUN_URL = 'https://github.test/owner/repo/actions/runs/7';

// Answers like gh for the alert: `--jq` runs through real jq, so the script's own filters are under test.
// The release decision reads GitHub through curl (GITHUB_CURL_STUB).
const GH_STUB = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$STUB/gh.log"
filter=.
previous=
for argument in "$@"; do
  if test "$previous" = --jq; then filter="$argument"; fi
  previous="$argument"
done
case "$*" in
  'issue list'*)
    # gh lists the newest 30 issues unless --limit says otherwise.
    limit=30
    if [[ "$*" =~ limit.([0-9]+) ]]; then limit="\${BASH_REMATCH[1]}"; fi
    jq --argjson limit "$limit" '.[:$limit]' "$STUB/issues.json"
    ;;
  *'/jobs?'*) jq -r "$filter" "$STUB/jobs.json" ;;
esac
`;

let stub = '';

beforeEach(() => {
  stub = temporaryDirectory('ci-alert-');
  writeFileSync(join(stub, 'gh'), GH_STUB);
  writeFileSync(join(stub, 'curl'), GITHUB_CURL_STUB);
  chmodSync(join(stub, 'gh'), 0o755);
  chmodSync(join(stub, 'curl'), 0o755);
  writeFileSync(join(stub, 'gh.log'), '');
  writeFileSync(join(stub, 'output'), '');
  writeOpenIssues([]);
  writeJobs([]);
});

function writeOpenIssues(issues: { number: number; title: string }[]) {
  writeFileSync(join(stub, 'issues.json'), JSON.stringify(issues));
}

function writeJobs(jobs: unknown[]) {
  writeFileSync(join(stub, 'jobs.json'), JSON.stringify({ total_count: jobs.length, jobs }));
}

function bash(cwd: string, script: string, args: string[], extraEnv: Record<string, string> = {}) {
  return spawnSync('bash', [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      GH_REPO: 'owner/repo',
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_SERVER_URL: 'https://github.test',
      GITHUB_RUN_ID: '7',
      GITHUB_REF: 'refs/heads/main',
      GITHUB_OUTPUT: join(stub, 'output'),
      ...extraEnv,
    },
  });
}

/** The gh calls that write to an issue. */
function issueWrites(args: string[], extraEnv: Record<string, string> = {}) {
  const result = bash(repositoryRoot, alertScript, args, extraEnv);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return readFileSync(join(stub, 'gh.log'), 'utf8')
    .split(/\n(?=issue |api )/)
    .filter((call) => /^issue (create|edit|comment|close)/.test(call));
}

test('a red run opens one issue that names the failed job, its step and the run', () => {
  writeJobs([
    { name: 'Full run / Unit', conclusion: 'success', steps: [] },
    {
      name: 'Full run / Browser 6',
      conclusion: 'cancelled',
      steps: [
        { name: 'Start the test server', conclusion: 'success' },
        { name: 'Run browser groups', conclusion: 'cancelled' },
      ],
    },
    { name: 'Alert', conclusion: null, steps: [] },
  ]);
  const [create, ...rest] = issueWrites(['run', TITLE, 'failure success skipped']);
  expect(rest).toEqual([]);
  expect(create).toContain(`issue create --title ${TITLE}`);
  expect(create).toContain('--label ci-alert');
  expect(create).toContain('- Full run / Browser 6: Run browser groups');
  expect(create).toContain(`Run: ${RUN_URL}`);
  expect(create).not.toContain('Full run / Unit');
  expect(create).not.toContain('- Alert');
});

test('a second red run updates the open issue instead of opening another', () => {
  writeOpenIssues([{ number: 12, title: TITLE }]);
  const writes = issueWrites(['run', TITLE, 'failure']);
  expect(writes).toHaveLength(2);
  expect(writes[0]).toStartWith('issue edit 12 --body');
  expect(writes[1]).toBe(`issue comment 12 --body Still failing: ${RUN_URL}\n`);
});

test('a run that tested nothing leaves the open issue body to the last run that did', () => {
  writeOpenIssues([{ number: 12, title: TITLE }]);
  const writes = issueWrites(['keep', TITLE, 'No date ran.']);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toStartWith('issue comment 12 --body No date ran.');
  expect(writes[0]).toContain(`Run: ${RUN_URL}`);
});

test('a run that tested nothing still opens an issue when none is open', () => {
  const [create, ...rest] = issueWrites(['keep', TITLE, 'No date ran.']);
  expect(rest).toEqual([]);
  expect(create).toContain(`issue create --title ${TITLE}`);
  expect(create).toContain('No date ran.');
});

test('a job a timeout cancelled counts as red', () => {
  expect(issueWrites(['run', TITLE, 'cancelled success'])[0]).toStartWith('issue create');
});

test('a green run closes the open issue of its own title only', () => {
  writeOpenIssues([
    { number: 12, title: 'CI alert: release' },
    { number: 13, title: `${TITLE} (proof)` },
    { number: 14, title: TITLE },
  ]);
  expect(issueWrites(['run', TITLE, 'success skipped'])).toEqual([
    `issue close 14 --comment Green again: ${RUN_URL}\n`,
  ]);
});

test('a green run closes a duplicate a race left behind', () => {
  writeOpenIssues([
    { number: 14, title: TITLE },
    { number: 15, title: TITLE },
  ]);
  expect(issueWrites(['run', TITLE, 'success'])).toEqual([
    `issue close 14 --comment Green again: ${RUN_URL}`,
    `issue close 15 --comment Green again: ${RUN_URL}\n`,
  ]);
});

// The production watcher closes its own alert and says why (.github/workflows/prod-watch.yml).
test('a close with a note says why, with the run', () => {
  writeOpenIssues([{ number: 14, title: 'Production alert: deploy' }]);
  expect(issueWrites(['close', 'Production alert: deploy', 'Production serves its head again.'])).toEqual([
    `issue close 14 --comment Production serves its head again.\n\nRun: ${RUN_URL}\n`,
  ]);
});

// The production watcher's handled-failure alert (lib/production-watch/watch.ts, `werkflow.failure`).
test('repeated handled failures keep one assigned issue open until the watcher closes it', () => {
  const title = 'Production alert: handled failures';
  const production = { AFFECTS_PRODUCTION: 'true' };
  const [create, ...rest] = issueWrites(
    ['keep', title, 'label createClient_insert_failed, code 23505: 12'],
    production,
  );
  expect(rest).toEqual([]);
  expect(create).toContain(`issue create --title ${title}`);
  expect(create).toContain('--label ci-alert --assignee tamaycbn');

  writeFileSync(join(stub, 'gh.log'), '');
  writeOpenIssues([{ number: 21, title }]);
  expect(
    issueWrites(['keep', title, 'label createClient_insert_failed, code 23505: 30'], production),
  ).toEqual([
    `issue comment 21 --body label createClient_insert_failed, code 23505: 30\n\nRun: ${RUN_URL}`,
    'issue edit 21 --add-assignee tamaycbn\n',
  ]);

  writeFileSync(join(stub, 'gh.log'), '');
  expect(issueWrites(['close', title, 'No handled failure for a day.'], production)).toEqual([
    `issue close 21 --comment No handled failure for a day.\n\nRun: ${RUN_URL}\n`,
  ]);
});

// ops/ci-alert.py in werkflow-planning dispatches only these titles; the production watcher writes
// its own alerts in prod-watch.yml, so a choice no caller raises is gone.
test('the production alert workflow offers exactly the titles the release, Boat key and agent login checks raise', () => {
  const workflow = readWorkflow('production-alert.yml');
  expect(workflow.at('on', 'workflow_dispatch', 'inputs', 'title', 'options')).toEqual([
    'CI alert: release',
    'CI alert: release (proof)',
    'Owner action: Boat key',
    'Owner action: agent login',
  ]);
  const text = readFileSync(join(repositoryRoot, WORKFLOWS_FOLDER, 'production-alert.yml'), 'utf8');
  expect(text).toContain('alert-issue.sh "$ACTION" "$TITLE" "$NOTE"');
  // A pending run replaces the older pending run of its group, so one alert cannot drop another's.
  expect(text).toContain('group: production-alert-${{ inputs.title }}\n');
});

// The recovery rehearsal runs on the owner's PC, outside GitHub Actions (ops/recovery-rehearsal.py in werkflow-planning).
test('a caller outside GitHub Actions names its own run in the issue', () => {
  const run = 'recovery rehearsal of 2026-11-07 18:30 UTC at abc1234';
  const title = 'CI alert: recovery rehearsal';
  const local = (args: string[]) => {
    writeFileSync(join(stub, 'gh.log'), '');
    const result = spawnSync('bash', [alertScript, ...args], {
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: `${stub}:${process.env.PATH}`,
        STUB: stub,
        GH_REPO: 'owner/repo',
        ALERT_RUN: run,
      },
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    return readFileSync(join(stub, 'gh.log'), 'utf8');
  };
  expect(local(['open', title, 'The rehearsal failed.'])).toContain(
    `issue create --title ${title} --body The rehearsal failed.\n\nRun: ${run} --label ci-alert\n`,
  );
  writeOpenIssues([{ number: 16, title }]);
  expect(local(['close', title])).toContain(`issue close 16 --comment Green again: ${run}\n`);
});

test('a failed issue lookup fails the job instead of passing without a report', () => {
  rmSync(join(stub, 'issues.json'));
  for (const args of [
    ['close', TITLE],
    ['open', TITLE, 'body'],
  ])
    expect(bash(repositoryRoot, alertScript, args).status, args[0]).not.toBe(0);
});

test('a green run with no open issue writes nothing', () => {
  expect(issueWrites(['run', TITLE, 'success success'])).toEqual([]);
});

test('a release stopped by a red full run is reported though every job passed', () => {
  const reason = 'The newest full run on main (abc) ended failure: https://github.test/run';
  const [create] = issueWrites([
    'run',
    'CI alert: release',
    'success skipped skipped skipped',
    'red-run',
    reason,
  ]);
  expect(create).toContain('issue create --title CI alert: release');
  expect(create).toContain(`The scheduled release did not ship. ${reason}`);
});

test('a release with nothing to ship neither reports nor closes an open issue', () => {
  writeOpenIssues([{ number: 12, title: 'CI alert: release' }]);
  const skip = ['no-change', 'main equals production'];
  expect(issueWrites(['run', 'CI alert: release', 'success skipped skipped skipped', ...skip])).toEqual([]);
});

const PRODUCTION = { AFFECTS_PRODUCTION: 'true' };

test('an alert that does not affect production opens without an assignee', () => {
  for (const args of [
    ['run', TITLE, 'failure'],
    ['keep', TITLE, 'No date ran.'],
  ]) {
    writeFileSync(join(stub, 'gh.log'), '');
    const [create, ...rest] = issueWrites(args);
    expect(rest, args[0]).toEqual([]);
    expect(create, args[0]).toStartWith('issue create');
    expect(create, args[0]).not.toContain('assignee');
  }
});

test('a production failure opens its alert with the owner assigned', () => {
  const [create, ...rest] = issueWrites(['run', 'CI alert: release', 'failure'], PRODUCTION);
  expect(rest).toEqual([]);
  expect(create).toStartWith('issue create --title CI alert: release');
  expect(create).toContain('--assignee tamaycbn');
});

test('an open alert that turns into a production failure gains the owner', () => {
  writeOpenIssues([{ number: 12, title: TITLE }]);
  const opened = issueWrites(['open', TITLE, 'A prod check failed.'], PRODUCTION);
  expect(opened.at(-1)).toBe('issue edit 12 --add-assignee tamaycbn\n');
  writeFileSync(join(stub, 'gh.log'), '');
  const kept = issueWrites(['keep', TITLE, 'No date ran.'], PRODUCTION);
  expect(kept.at(-1)).toBe('issue edit 12 --add-assignee tamaycbn\n');
});

test('an update that does not affect production changes no assignee', () => {
  writeOpenIssues([{ number: 12, title: TITLE }]);
  for (const args of [
    ['open', TITLE, 'A dev check failed.'],
    ['keep', TITLE, 'No date ran.'],
  ])
    for (const write of issueWrites(args)) expect(write, args[0]).not.toContain('assignee');
});

test('an unreadable production flag fails the job instead of guessing', () => {
  const result = bash(repositoryRoot, alertScript, ['run', TITLE, 'failure'], { AFFECTS_PRODUCTION: 'yes' });
  expect(result.status).not.toBe(0);
  expect(readFileSync(join(stub, 'gh.log'), 'utf8')).toBe('');
});

test('only the release, the rollback, the missed-run alert, the ruleset watch, the health check and the PROD inspection can assign the owner', () => {
  const workflows = join(repositoryRoot, WORKFLOWS_FOLDER);
  const callers = readdirSync(workflows).filter((file) =>
    readFileSync(join(workflows, file), 'utf8').includes('AFFECTS_PRODUCTION'),
  );
  expect(callers.sort()).toEqual([
    'health.yml',
    'prod-inspect.yml',
    'production-alert.yml',
    'release.yml',
    'rollback.yml',
    'rulesets.yml',
  ]);
  for (const file of ['release.yml', 'rollback.yml', 'production-alert.yml', 'prod-inspect.yml'])
    expect(readFileSync(join(workflows, file), 'utf8'), file).toContain('AFFECTS_PRODUCTION: true\n');
});

test('every caller of the health check names its environment first', () => {
  const callers = [
    ...readdirSync(join(repositoryRoot, WORKFLOWS_FOLDER)).map((file) => `${WORKFLOWS_FOLDER}/${file}`),
    ...readdirSync(join(repositoryRoot, '.github/scripts')).map((file) => `.github/scripts/${file}`),
  ];
  const calls = callers.flatMap((file) =>
    [
      ...readFileSync(join(repositoryRoot, file), 'utf8').matchAll(
        /(?:\$CHECK|bash \.github\/scripts\/health-check\.sh) (\S+)/g,
      ),
    ].map((call) => ({ file, environment: call[1] ?? '' })),
  );
  expect(calls.filter((call) => call.file === `${WORKFLOWS_FOLDER}/health.yml`).length).toBeGreaterThan(0);
  expect(calls.filter((call) => call.file === '.github/scripts/release-smoke.sh')).toEqual([
    { file: '.github/scripts/release-smoke.sh', environment: 'prod' },
  ]);
  for (const call of calls) expect(call.environment, call.file).toMatch(/^(dev|prod)$/);
});

test('a health check step reports its environment even when it fails', () => {
  const healthScript = join(repositoryRoot, '.github/scripts/health-check.sh');
  const missing = bash(repositoryRoot, healthScript, [
    'prod',
    'app-production',
    'endpoint',
    'UNSET_TOKEN',
    'x',
  ]);
  expect(missing.status).not.toBe(0);
  expect(readFileSync(join(stub, 'output'), 'utf8')).toBe('environment=prod\n');
  writeFileSync(join(stub, 'output'), '');
  const unknown = bash(repositoryRoot, healthScript, [
    'staging',
    'app-staging',
    'endpoint',
    'UNSET_TOKEN',
    'x',
  ]);
  expect(unknown.status).not.toBe(0);
  expect(readFileSync(join(stub, 'output'), 'utf8')).toBe('');
});

/** Runs health.yml's report on a stubbed gh and returns whether it passed and its calls. */
function healthReport(extraEnv: Record<string, string>) {
  writeFileSync(join(stub, 'gh.log'), '');
  const report = readWorkflow('health.yml').runStep('report', 'Open, update or close the health issue', {
    cwd: repositoryRoot,
    env: {
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      ALERT_RUN: RUN_URL,
      BREAK_CHECK: 'none',
      GITHUB_REF: 'refs/heads/main',
      GH_REPO: 'owner/repo',
      REPOSITORY: 'success',
      REPOSITORY_FAILED: '',
      REPOSITORY_PROD_FAILED: 'false',
      PRODUCTION: 'skipped',
      PRODUCTION_FAILED: '',
      PRODUCTION_PROD_FAILED: '',
      CI_QUEUE: 'success',
      EXPIRY_OUTCOME: 'success',
      EXPIRY_ALERTS: '',
      EXPIRY_TITLE: '',
      EXPIRY_ENVIRONMENT: '',
      ...extraEnv,
    },
  });
  return {
    passed: report.passed,
    output: report.output,
    calls: readFileSync(join(stub, 'gh.log'), 'utf8'),
  };
}

const HEALTH_TITLE = 'Weekly health check failed';
const EXPIRING = {
  EXPIRY_ALERTS: '- `PROD_TOKEN` (prod). Expires on 2027-01-30. Renew: Create its successor.',
  EXPIRY_TITLE: 'Owner action: keys expire on 2027-01-30',
  EXPIRY_ENVIRONMENT: 'prod',
};

test('an expiring production key opens an issue of its own on a passing run and assigns the owner', () => {
  writeOpenIssues([
    { number: 11, title: HEALTH_TITLE },
    { number: 12, title: 'Owner action: keys expire on 2027-01-24' },
    { number: 13, title: 'Owner action: keys expire on 2027-01-24 (proof)' },
    { number: 14, title: 'Owner action: Boat key' },
    { number: 15, title: 'Owner action: keys expire on different dates' },
  ]);
  const report = healthReport(EXPIRING);
  expect(report.passed, report.output).toBe(true);
  expect(report.calls).toContain(
    `issue create --title ${EXPIRING.EXPIRY_TITLE} --body ${EXPIRING.EXPIRY_ALERTS}`,
  );
  expect(report.calls).toContain('--assignee tamaycbn');
  expect(report.calls).not.toContain(`issue create --title ${HEALTH_TITLE}`);
  // The health issue has nothing left to report, and the older date was renewed.
  expect(report.calls.match(/^issue close \d+/gm)).toEqual(['issue close 12', 'issue close 11']);
});

test('an expired key is no failed check, while another failed check keeps its own issue', () => {
  const expired = {
    ...EXPIRING,
    EXPIRY_OUTCOME: 'failure',
    REPOSITORY: 'failure',
    EXPIRY_ENVIRONMENT: 'dev',
  };
  const alone = healthReport({ ...expired, REPOSITORY_FAILED: 'credential-expiry' });
  expect(alone.passed, alone.output).toBe(true);
  expect(alone.calls).toContain(`issue create --title ${EXPIRING.EXPIRY_TITLE}`);
  expect(alone.calls).not.toContain(HEALTH_TITLE);
  expect(alone.calls).not.toContain('--assignee');

  const both = healthReport({ ...expired, REPOSITORY_FAILED: 'credential-expiry vercel-token' });
  expect(both.passed).toBe(false);
  expect(both.calls).toContain(`issue create --title ${HEALTH_TITLE}`);
  expect(both.calls).toContain('- vercel-token');
  expect(both.calls).not.toContain('- credential-expiry');
});

test('the expiry issue closes once no key is due, never because the dates were unreadable', () => {
  writeOpenIssues([{ number: 12, title: EXPIRING.EXPIRY_TITLE }]);
  const unreadable = healthReport({
    EXPIRY_OUTCOME: 'failure',
    REPOSITORY: 'failure',
    REPOSITORY_FAILED: 'credential-expiry',
  });
  expect(unreadable.passed).toBe(false);
  expect(unreadable.calls).toContain('- credential-expiry');
  expect(unreadable.calls).not.toContain('issue close');

  const renewed = healthReport({});
  expect(renewed.passed, renewed.output).toBe(true);
  expect(renewed.calls).toContain('issue close 12');
});

test('an expiry issue behind 30 newer alerts still closes, and an open one is never opened twice', () => {
  const newer = Array.from({ length: 30 }, (_, index) => ({
    number: 100 - index,
    title: `CI alert: ${index}`,
  }));
  writeOpenIssues([...newer, { number: 12, title: EXPIRING.EXPIRY_TITLE }]);
  const again = healthReport(EXPIRING);
  expect(again.passed, again.output).toBe(true);
  expect(again.calls).toContain('issue comment 12');
  expect(again.calls).not.toContain('issue create');

  const renewed = healthReport({});
  expect(renewed.passed, renewed.output).toBe(true);
  expect(renewed.calls).toContain('issue close 12');
});

test('a proof run touches proof issues only', () => {
  writeOpenIssues([
    { number: 12, title: 'Owner action: keys expire on 2027-01-24' },
    { number: 13, title: 'Owner action: keys expire on 2027-01-24 (proof)' },
    { number: 15, title: HEALTH_TITLE },
    { number: 16, title: `${HEALTH_TITLE} (proof)` },
  ]);
  const report = healthReport({ ...EXPIRING, GITHUB_REF: 'refs/heads/proof' });
  expect(report.passed, report.output).toBe(true);
  expect(report.calls).toContain(`issue create --title ${EXPIRING.EXPIRY_TITLE} (proof)`);
  expect(report.calls.match(/^issue close \d+/gm)).toEqual(['issue close 13', 'issue close 16']);
});

function commit(cwd: string, message: string) {
  const git = spawnSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '--allow-empty', '-qm', message],
    { cwd, encoding: 'utf8' },
  );
  expect(git.status).toBe(0);
}

function revParse(cwd: string, ref: string) {
  return spawnSync('git', ['rev-parse', ref], { cwd, encoding: 'utf8' }).stdout.trim();
}

const NIGHTLY_RUN = {
  id: 3,
  head_sha: '@commit',
  head_branch: 'main',
  path: '.github/workflows/nightly.yml',
  event: 'schedule',
};

/** Runs the release decision on a repository whose main is `ahead` of production. */
function decide(
  mode: string,
  ahead: boolean,
  fullRunConclusion: string,
  run: object = NIGHTLY_RUN,
  job: object = {},
) {
  const repository = join(stub, 'repository');
  expect(spawnSync('git', ['init', '-qb', 'main', repository]).status).toBe(0);
  commit(repository, 'shipped');
  spawnSync('git', ['update-ref', 'refs/remotes/origin/production', 'HEAD'], { cwd: repository });
  if (ahead) commit(repository, 'new');
  writeFileSync(
    join(stub, 'runs.json'),
    JSON.stringify({
      total_count: 1,
      workflow_runs: [run],
    }),
  );
  writeJobs([
    {
      name: 'Full run / Check',
      id: 11,
      run_attempt: 1,
      head_sha: '@commit',
      status: 'completed',
      completed_at: '2026-11-06T09:00:00Z',
      conclusion: fullRunConclusion,
      html_url: 'https://github.test/job',
      ...job,
    },
  ]);
  const result = bash(repository, candidateScript, [mode], {
    COMMIT: revParse(repository, 'HEAD'),
  });
  expect(result.status).toBe(0);
  return {
    sha: revParse(repository, 'HEAD'),
    outputs: readFileSync(join(stub, 'output'), 'utf8').trim().split('\n'),
  };
}

test('a red starting commit names the failed run for fallback and the main alert', () => {
  const { sha, outputs } = decide('scheduled', true, 'failure');
  expect(outputs).toEqual([
    `sha=${sha}`,
    'red_run=3',
    'release=false',
    'skip=red-run',
    `skip_reason=The newest full run on main (${sha}) ended failure: https://github.test/job`,
  ]);
});

test('a suite still on Plan triggers a full run without supplying a failed run to the main alert', () => {
  const { sha, outputs } = decide('scheduled', true, '', NIGHTLY_RUN, {
    name: 'Full run / Plan',
    status: 'in_progress',
    completed_at: null,
    conclusion: null,
  });
  expect(outputs).toEqual([`sha=${sha}`, 'verified=false', 'release=true']);
});

test('a scheduled release with main equal to production skips quietly', () => {
  const { sha, outputs } = decide('scheduled', false, 'success');
  expect(outputs).toEqual([
    `sha=${sha}`,
    'release=false',
    'skip=no-change',
    `skip_reason=main (${sha}) equals production; nothing to release.`,
  ]);
});

test('a dry run stops where a scheduled run stops and marks nothing to ship', () => {
  const stopsOf = (mode: string, ahead: boolean, conclusion: string) => {
    writeFileSync(join(stub, 'output'), '');
    rmSync(join(stub, 'repository'), { recursive: true, force: true });
    const { sha, outputs } = decide(mode, ahead, conclusion);
    return outputs.map((line) => line.replaceAll(sha, '<sha>'));
  };
  const redRun = stopsOf('dry-run', true, 'failure');
  expect(redRun).toEqual(stopsOf('scheduled', true, 'failure'));
  expect(redRun).toContain('release=false');
  expect(redRun).toContain('skip=red-run');
  const noChange = stopsOf('dry-run', false, 'success');
  expect(noChange).toEqual(stopsOf('scheduled', false, 'success'));
  expect(noChange).toContain('release=false');
  expect(noChange).toContain('skip=no-change');
});

test('the skip output changes no decision: a green or manual release still goes on', () => {
  expect(decide('scheduled', true, 'success').outputs).toContain('release=true');
  writeFileSync(join(stub, 'output'), '');
  rmSync(join(stub, 'repository'), { recursive: true, force: true });
  const manual = decide('manual', true, 'failure').outputs;
  expect(manual).toContain('release=true');
  expect(manual).toContain('verified=false');
  expect(manual.join('\n')).not.toContain('skip');
});

test('a green full run on main from main-full-run.yml counts for the release', () => {
  const fullRun = (path: string, branch = 'main', event = 'workflow_dispatch') => {
    writeFileSync(join(stub, 'output'), '');
    rmSync(join(stub, 'repository'), { recursive: true, force: true });
    return decide('scheduled', true, 'success', { ...NIGHTLY_RUN, head_branch: branch, path, event }).outputs;
  };
  expect(fullRun('.github/workflows/main-full-run.yml')).toContain('verified=true');
  expect(fullRun('.github/workflows/ci.yml')).toContain('verified=false');
  expect(fullRun('.github/workflows/main-full-run.yml', 'main', 'pull_request')).toContain('verified=false');
  expect(fullRun('.github/workflows/main-full-run.yml', 'feature')).toContain('verified=false');
});

test("a red run report ends with the caller's detail", () => {
  writeJobs([
    {
      name: 'Full run / Browser 4',
      conclusion: 'failure',
      steps: [{ name: 'Run browser groups', conclusion: 'failure' }],
    },
  ]);
  const detail = 'Failed groups:\n\n- `audit:layout:job`';
  const [create] = issueWrites(['run', TITLE, 'failure'], { ALERT_DETAIL: detail });
  expect(create).toContain(
    `The run failed. Failed jobs:\n\n- Full run / Browser 4: Run browser groups\n\n${detail}\n\nRun: ${RUN_URL}`,
  );
});

test('the release reports a red suite on main independently of shipping and links the run that failed', () => {
  const release = readWorkflow('release.yml');
  expect(release.text('jobs', 'alert', 'if')).toContain('!cancelled() && !inputs.dry_run &&');
  const shipping = 'Open, update or close the alert issue';
  const main = 'Report the full run on main';
  const env = {
    PATH: `${stub}:${process.env.PATH}`,
    STUB: stub,
    GH_REPO: 'owner/repo',
    GITHUB_SERVER_URL: 'https://github.test',
    GITHUB_RUN_ID: '7',
  };
  writeJobs([
    { name: 'Full run / Fast', conclusion: 'failure', steps: [] },
    { name: 'Audit dependencies', conclusion: 'failure', steps: [] },
  ]);
  const report = (step: string, values: Record<string, string>) => {
    writeFileSync(join(stub, 'gh.log'), '');
    const result = release.runStep('alert', step, { cwd: repositoryRoot, env: { ...env, ...values } });
    expect(result.passed, result.output).toBe(true);
    return readFileSync(join(stub, 'gh.log'), 'utf8');
  };
  expect(release.step('alert', main).env).toEqual({
    GH_TOKEN: '${{ github.token }}',
    GH_REPO: '${{ github.repository }}',
    RED_RUN: '${{ needs.candidate.outputs.red_run }}',
    FULL_RESULT: '${{ needs.full.result }}',
    RELEASE_REPORT: 'main',
  });
  expect(release.step('alert', main).if).toContain("needs.full.result == 'cancelled'");
  for (const FULL_RESULT of ['failure', 'cancelled', 'skipped']) {
    const RED_RUN = FULL_RESULT === 'skipped' ? '42' : '';
    const calls = report(main, {
      RED_RUN,
      FULL_RESULT,
      RELEASE_REPORT: 'main',
    });
    expect(calls).toContain('issue create --title CI alert: full run on main');
    expect(calls).toContain(`/actions/runs/${RED_RUN || '7'}/jobs?`);
    expect(calls).toContain('Full run / Fast');
    expect(calls).not.toContain('Audit dependencies');
    expect(calls).not.toContain('--assignee');
  }
  const results = release.text('jobs', 'alert', 'steps', 1, 'env', 'RESULTS');
  expect(Array.from(results.match(/needs\.[a-z]+\.result/g) ?? [])).toEqual(
    ['candidate', 'select', 'dev', 'audit', 'release', 'smoke', 'proof'].map((job) => `needs.${job}.result`),
  );
  const shipped = {
    TITLE: 'CI alert: release',
    ...PRODUCTION,
    RELEASE_REPORT: 'shipping',
    RESULTS: 'success skipped',
    SKIP: 'red-run',
    SKIP_REASON: 'red',
    SMOKE: 'success',
    REASON: '',
  };
  writeOpenIssues([{ number: 12, title: shipped.TITLE }]);
  expect(report(shipping, shipped)).toContain('issue close 12');
  writeOpenIssues([]);
  const failed = report(shipping, { ...shipped, SMOKE: 'skipped', RESULTS: 'failure' });
  expect(failed).toContain('issue create --title CI alert: release');
  expect(failed).toContain('Audit dependencies');
  expect(failed).not.toContain('Full run / Fast');
  expect(failed).toContain('--assignee');
  expect(
    report(shipping, { ...shipped, SKIP: '', SMOKE: 'skipped', REASON: 'Nothing green. Run 7.' }),
  ).toContain('The scheduled release did not ship. Nothing green. Run 7.');
});
