// The caps that keep GitHub Actions lean, since merges slow down past a line of job-minutes, and
// well under the account's 60 concurrent jobs (docs/technical/testing.md, "CI"). Each assertion names
// the cap a later edit of a workflow would remove.
// check:changed scans .github/workflows/*.{yml,yaml}
import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAX_SHARDS } from './selection/ci-plan';
import { readWorkflow, WORKFLOWS_FOLDER } from './ci-workflow';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

test('only a newer push to a pull request cancels its older run through concurrency', () => {
  const ci = readWorkflow('ci.yml');
  // The whole key: an ordinary push to a PR (first attempt) keys `ci-<number>-diff`, since the
  // rerun suffix falls back to an empty string; any other fallback, such as a run id, would give
  // each push its own key and stop the cancelling.
  expect(ci.text('concurrency', 'group')).toBe(
    [
      'ci-${{ github.event.pull_request.number || github.sha }}',
      "-${{ inputs.full && 'full' || 'diff' }}",
      "${{ github.run_attempt != '1' && format('-rerun-{0}', github.event.pull_request.head.sha || github.sha) || '' }}",
    ].join(''),
  );
  expect(ci.text('concurrency', 'cancel-in-progress')).toBe("${{ github.event_name == 'pull_request' }}");
});

test('a run starts at most the planned browser shards at once, and the date look-ahead at most four legs', () => {
  expect(readWorkflow('ci.yml').at('jobs', 'browser', 'strategy', 'max-parallel')).toBe(MAX_SHARDS);
  const lookahead = readWorkflow('date-lookahead.yml');
  expect(lookahead.at('jobs', 'leg', 'strategy', 'max-parallel')).toBe(4);
  // One look-ahead at a time, and a new one never cancels a run in progress.
  expect(lookahead.at('concurrency')).toEqual({ group: 'date-lookahead', 'cancel-in-progress': false });
});

test('scheduled=true on a branch leaves the nightly on the manual path', () => {
  const nightly = readWorkflow('nightly.yml');
  expect(nightly.text('jobs', 'decide', 'if')).toBe(
    "github.ref == 'refs/heads/main' && inputs.scheduled && !inputs.alert_proof",
  );
});

test('release and nightly read Actions runs and jobs, while main still reads check runs', () => {
  for (const file of ['main-full-run.yml', 'nightly.yml', 'release.yml']) {
    const caller = readWorkflow(file);
    expect(caller.at('permissions', 'actions'), file).toBe('read');
    expect(caller.at('jobs', 'full', 'permissions', 'actions'), file).toBe('write');
  }
  expect(readWorkflow('release.yml').at('jobs', 'candidate', 'permissions')).toEqual({
    contents: 'read',
    actions: 'read',
    issues: 'read',
  });
  expect(readWorkflow('nightly.yml').at('jobs', 'decide', 'permissions')).toEqual({
    contents: 'read',
    actions: 'read',
  });
  const fullRun = readWorkflow('main-full-run.yml');
  expect(fullRun.at('jobs', 'decide', 'permissions')).toMatchObject({ checks: 'read' });
  expect(fullRun.at('jobs', 'alert', 'permissions')).toMatchObject({ checks: 'read', actions: 'read' });
});

test('a scheduled nightly skips only on a successful decision that found a green full run', () => {
  const nightly = readWorkflow('nightly.yml');
  expect(nightly.at('jobs', 'decide', 'outputs')).toEqual({
    head_has_full_run: '${{ steps.decide.outputs.head_has_full_run }}',
  });
  expect(nightly.step('decide', 'Decide whether the head has a full run')).toMatchObject({
    id: 'decide',
    run: 'bash .github/scripts/full-run-verdict.sh head',
  });
  expect(nightly.at('jobs', 'full', 'needs')).toBe('decide');
  expect(nightly.text('jobs', 'full', 'if')).toBe(
    "${{ !cancelled() && !inputs.alert_proof && !(needs.decide.result == 'success' && needs.decide.outputs.head_has_full_run == 'true') }}",
  );
});

// Rule test: deeper properties run even when the full suite is reused, and their failure reaches Alert.
test('nightly properties fail the existing alert dependency without adding a job or timeout', () => {
  const nightly = readWorkflow('nightly.yml');
  expect(nightly.step('quarantine', 'Deeper property tests')).toEqual({
    name: 'Deeper property tests',
    env: { WERKFLOW_PROPERTY_RUNS: '500' },
    run: 'bun run test:properties',
  });
  expect(nightly.text('jobs', 'quarantine', 'if')).toBe('${{ !inputs.alert_proof }}');
  expect(nightly.at('jobs', 'quarantine', 'needs')).toBeUndefined();
  expect(nightly.at('jobs', 'quarantine', 'continue-on-error')).toBeUndefined();
  expect(nightly.at('jobs', 'quarantine', 'timeout-minutes')).toBe(10);
  expect(nightly.at('jobs', 'alert', 'needs')).toContain('quarantine');
});

test('every job of every workflow (.yml or .yaml) that runs on a runner has its own timeout, so a hung job never runs for 6 hours unnoticed', () => {
  const folder = resolve(import.meta.dir, '../..', WORKFLOWS_FOLDER);
  const files = readdirSync(folder).filter((file) => /\.ya?ml$/.test(file));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const jobs = readWorkflow(file).at('jobs');
    if (!isRecord(jobs)) throw new Error(`${file} has no jobs`);
    for (const [name, job] of Object.entries(jobs)) {
      // A call of another workflow takes the called jobs' timeouts.
      if (!isRecord(job) || 'uses' in job) continue;
      expect(typeof job['timeout-minutes'], `${file} ${name}`).toBe('number');
    }
  }
});
