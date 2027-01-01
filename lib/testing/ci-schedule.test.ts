// check:changed scans .github/workflows/{ci,main-full-run,nightly,release}.yml
import { beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { temporaryDirectory } from './temporary-directory';
import { FULL_RUN_SLOTS } from './ci/full-run';
import { readWorkflow, WORKFLOWS_FOLDER } from './ci-workflow';

const repositoryRoot = resolve(import.meta.dir, '../..');
const candidateScript = join(repositoryRoot, '.github/scripts/release-candidate.sh');

const releaseWorkflow = readFileSync(join(repositoryRoot, WORKFLOWS_FOLDER, 'release.yml'), 'utf8');
const mainFullRunWorkflow = readFileSync(join(repositoryRoot, WORKFLOWS_FOLDER, 'main-full-run.yml'), 'utf8');
const mainFullRunScript = readFileSync(join(repositoryRoot, '.github/scripts/main-full-run.sh'), 'utf8');

let stub = '';

beforeEach(() => {
  stub = temporaryDirectory('ci-schedule-');
});

test('no cron and no hold job: the release waits for a dispatch, and the timer finds its own by name', () => {
  // A cron run starts up to 10 hours late and held a runner until 03:30 (werk-flow/werkflow-planning#503).
  expect(Object.keys(readWorkflow('release.yml').at('on') ?? {})).toEqual(['workflow_dispatch']);
  expect(releaseWorkflow).not.toContain('hold-until');
  expect(readWorkflow('release.yml').at('jobs', 'candidate', 'needs')).toBeUndefined();
  // The timer's dispatch (-f scheduled=true) decides as a scheduled run, every other one as asked.
  expect(readWorkflow('release.yml').step('candidate', 'Decide the release').env).toMatchObject({
    MODE: "${{ inputs.dry_run && 'dry-run' || inputs.scheduled && 'scheduled' || 'manual' }}",
  });
  // ops/ci-alert.py counts a run of this name as the night's release, and no other dispatch. It
  // dispatches only while it finds this exact line in the raw file, so a folded block would stop it.
  expect(releaseWorkflow).toContain(
    "\nrun-name: ${{ inputs.scheduled && 'Scheduled release' || 'release' }}\n",
  );
});

test('the nightly states its dispatch window in the form the timer reads, short enough to catch up before the alert', () => {
  // ops/ci-alert.py in werk-flow/werkflow-planning reads this raw line and dispatches no nightly without
  // it. The window and the six hours of catch-up have to end within its twelve hours of grace.
  const nightly = readFileSync(join(repositoryRoot, WORKFLOWS_FOLDER, 'nightly.yml'), 'utf8');
  const minutes = /^ {2}CI_ALERT_DISPATCH_WINDOW_MINUTES: '([1-9][0-9]*)'$/m.exec(nightly)?.[1];
  expect(minutes).toBeDefined();
  expect(Number(minutes)).toBeLessThan(6 * 60);
});

test('a full run of the nightly ends before the release decides, however late the timer dispatches it', () => {
  // The timer dispatches from 17:00 through the window and six hours of catch-up. The release decides at
  // 03:30 and starts a full run of its own when the nightly's is not over. Berlin changes its clocks on a
  // Sunday, which has no release.
  const untilRelease = (24 - 17 + 3.5) * 60;
  const nightly = readWorkflow('nightly.yml');
  const ci = readWorkflow('ci.yml');
  const minutes = (workflow: typeof ci, job: string) =>
    z.number().parse(workflow.at('jobs', job, 'timeout-minutes'));
  const needs = z.union([z.array(z.string()), z.string().transform((job) => [job])]).default([]);
  /** The longest that `job` can end after the run started. */
  const endOf = (job: string): number =>
    minutes(ci, job) + Math.max(0, ...needs.parse(ci.at('jobs', job, 'needs')).map(endOf));
  const latestStart = Number(nightly.text('env', 'CI_ALERT_DISPATCH_WINDOW_MINUTES')) + 6 * 60;
  expect(latestStart + minutes(nightly, 'decide') + endOf('check')).toBeLessThan(untilRelease);
});

test.each([
  ['nightly.yml', 'Nightly', ' && !inputs.alert_proof'],
  ['date-lookahead.yml', 'Date look-ahead', ' && !inputs.date && !inputs.alert_proof'],
])(
  '%s names only a scheduled dispatch on main with a slot and token as the timer run',
  (file, manual, guards) => {
    const workflow = readWorkflow(file);
    expect(Object.keys(workflow.at('on') ?? {})).toEqual(['workflow_dispatch']);
    expect(workflow.at('on', 'workflow_dispatch', 'inputs', 'scheduled')).toMatchObject({
      type: 'boolean',
      default: false,
    });
    for (const input of ['slot', 'token']) {
      expect(workflow.at('on', 'workflow_dispatch', 'inputs', input)).toMatchObject({
        type: 'string',
        default: '',
      });
    }
    expect(workflow.text('run-name')).toBe(
      "${{ github.ref == 'refs/heads/main' && inputs.scheduled && inputs.slot && inputs.token" +
        guards +
        " && format('Scheduled {0} · {1}', inputs.slot, inputs.token) || '" +
        manual +
        "' }}",
    );
  },
);

test('main gets a full run for landed changes every 6 hours from 06:00 to 20:00 Berlin, and no job waits for it', () => {
  // GitHub starts scheduled runs hours late (#184), so ops/ci-alert.py in werk-flow/werkflow-planning
  // dispatches the workflow, and the workflow decides at once whether a full run is due.
  expect(mainFullRunWorkflow).toMatch(/\non:\n {2}workflow_dispatch:\n\n/);
  expect(mainFullRunWorkflow).not.toMatch(/\n {2}(schedule|push):/);
  expect(mainFullRunWorkflow).not.toMatch(/\bsleep\b/);
  // Berlin's window and the interval belong to the
  // repository's rule owns them (lib/testing/ci/full-run.ts), and the script asks it.
  expect(FULL_RUN_SLOTS).toEqual({ first: '06:00', last: '20:00', intervalMs: 6 * 3600 * 1000 });
  expect(mainFullRunScript).toContain('bun scripts/ci/full-run.ts due');
  // The decision ends in minutes.
  expect(mainFullRunWorkflow).toMatch(
    /\n {2}decide:\n {4}name: Decide\n {4}runs-on: .+\n {4}timeout-minutes: 5\n/,
  );
  // Two full runs on main never overlap: one run decides at a time, and none cancels another.
  expect(mainFullRunWorkflow).toContain(
    'group: main-full-run-${{ github.ref }}\n  cancel-in-progress: false\n',
  );
});

test('a scheduled run whose commit production already passed ends quietly with nothing to do', () => {
  const repository = join(stub, 'repository');
  const git = (...args: string[]) => {
    const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
      cwd: repository,
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    return result.stdout.trim();
  };
  expect(spawnSync('git', ['init', '-qb', 'main', repository]).status).toBe(0);
  git('commit', '--allow-empty', '-qm', 'held');
  const held = git('rev-parse', 'HEAD');
  git('commit', '--allow-empty', '-qm', 'shipped by hand');
  git('update-ref', 'refs/remotes/origin/production', 'HEAD');
  git('checkout', '-q', held);
  // The decision needs no full run here: a GitHub read would fail the run.
  writeFileSync(join(stub, 'curl'), '#!/usr/bin/env bash\nexit 1\n');
  chmodSync(join(stub, 'curl'), 0o755);
  const output = join(stub, 'output');
  for (const mode of ['scheduled', 'dry-run']) {
    writeFileSync(output, '');
    const result = spawnSync('bash', [candidateScript, mode], {
      cwd: repository,
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: `${stub}:${process.env.PATH}`,
        GITHUB_REF: 'refs/heads/main',
        GITHUB_OUTPUT: output,
      },
    });
    expect(result.status, mode).toBe(0);
    expect(readFileSync(output, 'utf8').trim().split('\n'), mode).toEqual([
      `sha=${held}`,
      'release=false',
      'skip=no-change',
      `skip_reason=production already contains ${held}; a later release shipped it.`,
    ]);
  }
  // A manual run still refuses to move production backwards, and says why.
  const manual = spawnSync('bash', [candidateScript, 'manual'], {
    cwd: repository,
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      GITHUB_REF: 'refs/heads/main',
      GITHUB_OUTPUT: output,
    },
  });
  expect(manual.status, manual.stdout + manual.stderr).not.toBe(0);
  expect(manual.stdout + manual.stderr).toContain('production is not an ancestor of main');
});
