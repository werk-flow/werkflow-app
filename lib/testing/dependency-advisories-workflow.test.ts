// check:changed scans .github/workflows/*.{yml,yaml} .github/scripts/rollback-in-place.sh
// A new advisory reaches main without a push. So each release audits exactly the commit it ships, and
// the nightly and the date look-ahead audit main under one alert of their own
// (docs/technical/security.md, "Supply chain").
import { beforeEach, expect, test } from 'bun:test';
import { chmodSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readWorkflow, WORKFLOWS_FOLDER } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../..');
const release = readWorkflow('release.yml');
const AUDIT = 'bun run security:dependencies';
/** The epoch second the stubbed `date` answers. */
const NOW = 1_800_000_000;
/** Read inside each test, so a missing file fails only the tests about it. */
const readAdvisories = () => readWorkflow('dependency-advisories.yml');

let stub = '';

beforeEach(() => {
  stub = temporaryDirectory('dependency-advisories-');
});

/** An executable of this name, first on the step's PATH. */
function command(name: string, script: string): void {
  writeFileSync(join(stub, name), `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(join(stub, name), 0o755);
}

const stubbedPath = () => `${stub}:${process.env.PATH}`;

test('every release audits exactly the commit it ships, whether or not it reuses a full run', () => {
  expect(release.at('jobs', 'audit', 'needs')).toBe('select');
  // No `verified` here: the reused full run is the one that can predate an advisory.
  expect(release.at('jobs', 'audit', 'if')).toBe(
    "!cancelled() && needs.select.result == 'success' && needs.select.outputs.sha != ''",
  );
  expect(release.at('jobs', 'audit', 'steps', 0, 'with')).toEqual({
    ref: '${{ needs.select.outputs.sha }}',
    'persist-credentials': false,
  });
  expect(release.text('jobs', 'audit', 'steps', 0, 'with', 'ref')).toBe(
    release.text('jobs', 'release', 'steps', 1, 'with', 'ref'),
  );
  expect(release.text('jobs', 'audit', 'steps', 2, 'run')).toContain(AUDIT);
});

test('only a passed audit lets the release ship, and a refused one opens the release alert', () => {
  expect(release.at('jobs', 'release', 'needs')).toEqual(['select', 'dev', 'audit']);
  // The condition starts with !cancelled(), so `needs` alone would ship after a failed audit.
  const condition = release.text('jobs', 'release', 'if');
  expect(condition).toStartWith('!cancelled() && ');
  expect(condition.split(/\s*&&\s*/)).toContain("needs.audit.result == 'success'");
  expect(condition.replace(/\((?:[^()]|\([^()]*\))*\)/g, '')).not.toContain('||');
  expect(release.at('jobs', 'alert', 'needs')).toContain('audit');
  for (const job of ['audit', 'release'])
    expect(release.at('jobs', job, 'continue-on-error')).toBeUndefined();
});

const production = 'a'.repeat(40);
const auditStep = 'Audit the dependencies of the candidate';

/** The workflows whose text holds `text`. */
const workflowsWith = (text: string): string[] => {
  const workflows = join(repositoryRoot, WORKFLOWS_FOLDER);
  return readdirSync(workflows).filter(
    (file) => /\.ya?ml$/.test(file) && readFileSync(join(workflows, file), 'utf8').includes(text),
  );
};

test('only the release audit asks to carry advisories as it ships', () => {
  expect(workflowsWith('--release-lock')).toEqual(['release.yml']);
  expect(JSON.stringify(release.at('jobs')).split('--release-lock')).toHaveLength(2);
  expect(release.step('audit', auditStep).run).toContain('--release-lock');
});

test('only a full run of main passes an advisory production already has', () => {
  const ci = readWorkflow('ci.yml');
  const step = "Read production's lockfile";
  expect(workflowsWith('CI_PRODUCTION_LOCK')).toEqual(['ci.yml']);
  expect(JSON.stringify(ci.at('jobs')).split('CI_PRODUCTION_LOCK')).toHaveLength(2);
  // A pull request, the queue, a push and a proof on a branch call ci.yml without `full` or off main.
  expect(ci.step('fast', step)).toMatchObject({ id: 'production', if: 'inputs.full' });
  const steps = ci.at('jobs', 'fast', 'steps');
  expect(Array.isArray(steps) ? steps.at(-1) : undefined).toMatchObject({
    uses: './.github/actions/ci-job',
    env: { CI_PRODUCTION_LOCK: '${{ steps.production.outputs.lock }}' },
    with: { job: 'fast' },
  });
  command('git', 'test "$*" = "show origin/production:bun.lock" && echo lock && exit "$SHOW"');
  const output = join(stub, 'output');
  const read = (ref: string, show = '0') => {
    writeFileSync(output, '');
    const { passed } = ci.runStep('fast', step, {
      env: {
        PATH: stubbedPath(),
        GITHUB_OUTPUT: output,
        GITHUB_REF: ref,
        RUNNER_TEMP: stub,
        SHOW: show,
      },
    });
    return { passed, output: readFileSync(output, 'utf8') };
  };
  const lock = join(stub, 'production.lock');
  expect(read('refs/heads/main')).toEqual({ passed: true, output: `lock=${lock}\n` });
  expect(readFileSync(lock, 'utf8')).toBe('lock\n');
  // Without the output the audit stays strict. A branch name differs from main by its case alone.
  for (const ref of ['refs/heads/Main', 'refs/heads/topic', 'refs/tags/main'])
    expect(read(ref), ref).toEqual({ passed: true, output: '' });
  // A failed read fails the job.
  expect(read('refs/heads/main', '1')).toEqual({ passed: false, output: '' });
});

test('the audit step fails with the audit and records when and against which commit it asked', () => {
  const output = join(stub, 'output');
  command('date', `echo ${NOW}`);
  command(
    'git',
    `case "$*" in
    "fetch --no-tags --depth=1 origin refs/heads/production") exit "$FETCH" ;;
    "rev-parse FETCH_HEAD") echo ${production} ;;
    "show FETCH_HEAD:bun.lock") echo lock ;;
    *) exit 9 ;;
  esac`,
  );
  const run = (fetch = '0') => {
    writeFileSync(output, '');
    return release.runStep('audit', auditStep, {
      env: { PATH: stubbedPath(), GITHUB_OUTPUT: output, RUNNER_TEMP: stub, FETCH: fetch },
    }).passed;
  };
  for (const [exit, passed] of [
    [0, true],
    [1, false],
  ] as const) {
    command(
      'bun',
      `test "$*" = "run security:dependencies --release-lock $RUNNER_TEMP/production.lock" || exit 9
      test "$(cat "$4")" = lock || exit 9
      echo carried=true >> "$GITHUB_OUTPUT"
      exit ${exit}`,
    );
    expect(run()).toBe(passed);
    expect(readFileSync(output, 'utf8')).toBe(`audited_at=${NOW}\nproduction=${production}\ncarried=true\n`);
  }
  command('bun', 'echo carried=false >> "$GITHUB_OUTPUT"');
  expect(run('1')).toBe(false);
  // An old selected script can exit zero without understanding the flag.
  command('bun', 'exit 0');
  expect(run()).toBe(false);
  expect(release.at('jobs', 'audit', 'outputs')).toEqual({
    audited_at: '${{ steps.audit.outputs.audited_at }}',
    production: '${{ steps.audit.outputs.production }}',
    carried: '${{ steps.audit.outputs.carried }}',
  });
});

test('even a manual rerun carries only from the same branch and live build, outside rollback', () => {
  const step = 'Hold while a rollback is in place';
  expect(release.step('release', step).env).toMatchObject({
    CARRIED: '${{ needs.audit.outputs.carried }}',
    BASELINE: '${{ needs.audit.outputs.production }}',
  });
  command('gh', 'echo "$ROLLBACK"');
  command('git', 'test "$*" = "rev-parse origin/production" && echo "$BRANCH"');
  command(
    'curl',
    `echo "const SHELL_VERSION = \\"$LIVE\\";"
    echo 'worker source'
    exit "$HTTP"`,
  );
  const accepts = (overrides: Record<string, string>) =>
    release.runStep('release', step, {
      cwd: repositoryRoot,
      env: {
        PATH: stubbedPath(),
        GITHUB_OUTPUT: join(stub, 'output'),
        SCHEDULED: 'false',
        CARRIED: 'true',
        BASELINE: production,
        BRANCH: production,
        LIVE: production,
        HTTP: '0',
        ...overrides,
      },
    }).passed;
  const rollback = { ROLLBACK: '{"number":12,"body":"Attempt: 1-1."}' };
  expect(accepts({})).toBe(true);
  expect(accepts(rollback)).toBe(false);
  expect(accepts({ ...rollback, CARRIED: 'false' })).toBe(true);
  expect(accepts({ LIVE: 'b'.repeat(40) })).toBe(false);
  expect(accepts({ BRANCH: 'b'.repeat(40) })).toBe(false);
  expect(accepts({ HTTP: '22' })).toBe(false);
  expect(accepts({ CARRIED: '' })).toBe(false);
});

test('a rerun of the release job alone refuses an audit a day old, before it holds the deploy key', () => {
  const refusal = 'Refuse an audit older than a day';
  expect(release.at('jobs', 'release', 'steps', 0, 'name')).toBe(refusal);
  expect(release.step('release', refusal).env).toEqual({
    AUDITED_AT: '${{ needs.audit.outputs.audited_at }}',
  });
  command('date', `echo ${NOW}`);
  const accepts = (audited: string) =>
    release.runStep('release', refusal, { env: { PATH: stubbedPath(), AUDITED_AT: audited } }).passed;
  expect(accepts(String(NOW))).toBe(true);
  expect(accepts(String(NOW - 86_399))).toBe(true);
  expect(accepts(String(NOW - 86_400))).toBe(false);
  // An audit that recorded no time proves no age.
  expect(accepts('')).toBe(false);
  expect(accepts('soon')).toBe(false);
});

test('a rollback waits for no audit: it is the way out of an incident and serves a build that shipped', () => {
  const rollback = readWorkflow('rollback.yml');
  expect(Object.keys(Object(rollback.at('jobs')))).toEqual(['plan', 'rollback', 'alert']);
  expect(JSON.stringify(rollback.at('jobs'))).not.toContain('security:dependencies');
});

test('the nightly and the look-ahead audit main on every run there, also when the full run is skipped', () => {
  const advisories = readAdvisories();
  const callers = [
    ['nightly.yml', "${{ github.ref == 'refs/heads/main' && !inputs.alert_proof }}"],
    ['date-lookahead.yml', "${{ github.ref == 'refs/heads/main' && !inputs.date && !inputs.alert_proof }}"],
  ] as const;
  for (const [file, condition] of callers) {
    const caller = readWorkflow(file);
    expect(caller.at('jobs', 'dependencies', 'uses'), file).toBe(
      './.github/workflows/dependency-advisories.yml',
    );
    // A need would skip the audit with the job it waits for.
    expect(caller.at('jobs', 'dependencies', 'needs'), file).toBeUndefined();
    expect(caller.at('jobs', 'dependencies', 'if'), file).toBe(condition);
    // An advisory has an alert of its own and must neither open nor hold open the caller's.
    expect(caller.at('jobs', 'alert', 'needs'), file).not.toContain('dependencies');
  }
  expect(advisories.at('on')).toEqual({ workflow_call: null });
  expect(advisories.step('audit', 'Audit the dependencies').run).toBe(AUDIT);
  // The caller's commit, main's head.
  expect(advisories.at('jobs', 'audit', 'steps', 0, 'with')).toEqual({ 'persist-credentials': false });
});

test('the job that runs installed packages holds no secret and no token that can write', () => {
  const advisories = readAdvisories();
  for (const [workflow, job] of [
    [release, 'audit'],
    [advisories, 'audit'],
  ] as const) {
    expect(JSON.stringify(workflow.at('jobs', job))).not.toMatch(/secrets\.|github\.token/);
    expect(workflow.at('jobs', job, 'permissions')).toBeUndefined();
    expect(workflow.at('jobs', job, 'environment')).toBeUndefined();
  }
  expect(release.at('permissions')).toEqual({ contents: 'read', actions: 'read' });
  expect(advisories.at('permissions')).toEqual({ contents: 'read' });
});

/** The gh calls of the report for an audit that ended with `result`, with these alert issues open. */
function report(result: string, open: readonly { number: number; title: string }[]): string {
  const advisories = readAdvisories();
  const log = join(stub, 'gh.log');
  writeFileSync(log, '');
  writeFileSync(join(stub, 'open.json'), JSON.stringify(open));
  command(
    'gh',
    `echo "$*" >> "${log}"\nif test "$1 $2" = "issue list"; then cat "${join(stub, 'open.json')}"; fi`,
  );
  const step = 'Open, update or close the alert issue';
  const title = advisories.text('jobs', 'alert', 'steps', 1, 'env', 'TITLE');
  const run = advisories.runStep('alert', step, {
    cwd: repositoryRoot,
    env: {
      PATH: stubbedPath(),
      GH_REPO: 'owner/repo',
      GITHUB_SERVER_URL: 'https://github.test',
      GITHUB_RUN_ID: '7',
      TITLE: title,
      RESULTS: result,
      ALERT_DETAIL: advisories.text('jobs', 'alert', 'steps', 1, 'env', 'ALERT_DETAIL'),
    },
  });
  expect(run.passed, run.output).toBe(true);
  return readFileSync(log, 'utf8');
}

test('a red audit opens one issue, the next red one updates it, and the next green one closes it', () => {
  const alert = { number: 12, title: 'CI alert: dependency advisories' };
  const nightly = { number: 11, title: 'CI alert: nightly' };
  const opened = report('failure', [nightly]);
  expect(opened).toContain(`issue create --title ${alert.title} --body`);
  expect(opened).toContain('names each unreviewed advisory');
  // Only a release failure assigns the owner.
  expect(opened).not.toContain('assignee');

  const updated = report('failure', [nightly, alert]);
  expect(updated).toContain('issue edit 12 --body');
  expect(updated).not.toContain('issue create');

  const closed = report('success', [nightly, alert]);
  expect(closed).toContain('issue close 12');
  expect(closed).not.toContain('issue close 11');
});

test('the report runs after a red audit, one at a time across both callers, and alone may write issues', () => {
  const advisories = readAdvisories();
  expect(advisories.at('jobs', 'alert', 'needs')).toBe('audit');
  expect(advisories.at('jobs', 'alert', 'if')).toBe('${{ !cancelled() }}');
  expect(advisories.at('jobs', 'alert', 'concurrency')).toBe('dependency-advisories-alert');
  expect(advisories.step('alert', 'Open, update or close the alert issue').env).toMatchObject({
    RESULTS: '${{ needs.audit.result }}',
  });
  expect(advisories.at('jobs', 'alert', 'permissions')).toEqual({
    contents: 'read',
    actions: 'read',
    issues: 'write',
  });
});
