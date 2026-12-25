// The weekly CI queue check (.github/scripts/ci-queue.sh) measures what a job waited for a runner.
import { beforeEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from './temporary-directory';

const script = resolve(import.meta.dir, '../../.github/scripts/ci-queue.sh');

// Answers like gh: `--jq` runs through real jq, so the script's own filters are under test. A run
// listed in `broken` fails every jobs request, one listed in `flaky` only the first. Each jobs
// request appends its run to `requests`.
const GH_STUB = `#!/usr/bin/env bash
filter=.
previous=
run=
for argument in "$@"; do
  if test "$previous" = --jq; then filter="$argument"; fi
  if [[ "$argument" =~ /runs/([0-9]+)/jobs ]]; then run="\${BASH_REMATCH[1]}"; fi
  previous="$argument"
done
case "$*" in
  *'event=pull_request'*) jq -r "$filter" "$STUB/pull_request.json" ;;
  *'/nightly.yml/runs?'*'&branch=main'*) jq -r "$filter" "$STUB/nightly.json" ;;
  *'/release.yml/runs?'*'&branch=main'*) jq -r "$filter" "$STUB/release.json" ;;
  *'/main-full-run.yml/runs?'*'&branch=main'*) jq -r "$filter" "$STUB/full_run.json" ;;
  *'event=push&branch=main'*) jq -r "$filter" "$STUB/push.json" ;;
  *'/jobs?'*)
    echo "$run" >> "$STUB/requests"
    if grep -qx "$run" "$STUB/broken"; then echo 'gh: Server Error (HTTP 502)' >&2; exit 1; fi
    if grep -qx "$run" "$STUB/flaky" && ! test -e "$STUB/failed-$run"; then
      touch "$STUB/failed-$run"
      echo "invalid character '<' looking for beginning of value" >&2
      exit 1
    fi
    jq -r "$filter" "$STUB/jobs-$run.json" ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`;

let stub = '';

beforeEach(() => {
  stub = temporaryDirectory('ci-queue-');
  writeFileSync(join(stub, 'gh'), GH_STUB);
  chmodSync(join(stub, 'gh'), 0o755);
  writeFileSync(join(stub, 'summary'), '');
  writeFileSync(join(stub, 'broken'), '');
  writeFileSync(join(stub, 'flaky'), '');
  writeFileSync(join(stub, 'requests'), '');
  writeRuns('pull_request', []);
  writeRuns('push', []);
  writeRuns('full_run', []);
  writeRuns('nightly', []);
  writeRuns('release', []);
});

/** How often the check requested the jobs of one run. */
function requests(run: number) {
  return readFileSync(join(stub, 'requests'), 'utf8')
    .split('\n')
    .filter((line) => line === String(run)).length;
}

function writeRuns(kind: 'pull_request' | 'push' | 'full_run' | 'nightly' | 'release', ids: number[]) {
  writeFileSync(join(stub, `${kind}.json`), JSON.stringify({ workflow_runs: ids.map((id) => ({ id })) }));
}

const CREATED = Date.parse('2026-11-07T10:00:00Z');

const at = (seconds: number): string => new Date(CREATED + seconds * 1000).toISOString().replace('.000', '');

/** A job, Fast unless named, that started at once and ran for `seconds`. */
const ranJob = (seconds: number, conclusion = 'success', name = 'Fast') => ({
  name,
  conclusion,
  created_at: at(0),
  started_at: at(0),
  completed_at: at(seconds),
  runner_name: 'GitHub Actions 1',
});

/** A job created at 10:00 that a runner started after `queueSeconds`, or that never got a runner. */
function job(queueSeconds: number | null) {
  return {
    created_at: at(0),
    started_at: queueSeconds === null ? null : at(queueSeconds),
    runner_name: queueSeconds === null ? null : 'GitHub Actions 1',
  };
}

function writeJobs(run: number, queues: (number | null)[], ran: ReturnType<typeof ranJob>[] = []) {
  writeFileSync(join(stub, `jobs-${run}.json`), JSON.stringify({ jobs: [...queues.map(job), ...ran] }));
}

function check(ceiling: string, extraEnv: Record<string, string> = {}) {
  return spawnSync('bash', [script, ceiling, '10', '38'], {
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_STEP_SUMMARY: join(stub, 'summary'),
      CI_QUEUE_RETRY_SECONDS: '0',
      ...extraEnv,
    },
  });
}

/** Pull requests wait 0.5, 1, 2 and 10 min, and a job without a runner; main waits 0 and 5 min. */
function writeWeek() {
  writeRuns('pull_request', [11, 12]);
  writeJobs(11, [60, 120, 600, null]);
  writeJobs(12, [30]);
  writeRuns('push', [21]);
  writeJobs(21, [0, 300]);
}

test("a week's queue reports p50 and p90 per kind, without the jobs that never got a runner", () => {
  writeWeek();
  const result = check('10');
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const summary = readFileSync(join(stub, 'summary'), 'utf8');
  expect(summary).toContain('| Pull requests | 2 | 4 | 1 min | 10 min |');
  expect(summary).toContain('| Pushes to main | 1 | 2 | 0 min | 5 min |');
  expect(result.stdout).toContain('ci-queue: ok');
});

test('a p90 above the ceiling fails the check and names the kind that waited', () => {
  writeWeek();
  const result = check('9');
  expect(result.status).toBe(1);
  expect(result.stdout).toContain(
    '::error title=ci-queue::CI jobs waited longer for a runner than 9 min at p90: pull requests 10 min.',
  );
});

test('a failed jobs request fails the check instead of measuring fewer jobs', () => {
  writeWeek();
  writeFileSync(join(stub, 'broken'), '12\n');
  const result = check('10');
  expect(result.status).not.toBe(0);
  expect(result.stdout).not.toContain('ci-queue: ok');
  expect(readFileSync(join(stub, 'summary'), 'utf8')).toBe('');
  expect(requests(12)).toBe(3);
});

test('a failed request is asked again, so a passing GitHub error measures the whole week', () => {
  writeWeek();
  writeFileSync(join(stub, 'flaky'), '12\n');
  const result = check('10');
  expect(result.status).toBe(0);
  expect(requests(12)).toBe(2);
  expect(readFileSync(join(stub, 'summary'), 'utf8')).toContain('| Pull requests | 2 | 4 | 1 min | 10 min |');
});

test('a week without runs passes and says so', () => {
  const result = check('10');
  expect(result.status).toBe(0);
  expect(readFileSync(join(stub, 'summary'), 'utf8')).toContain('| Pull requests | 0 | 0 | - min | - min |');
});

test('the proof run breaks the ceiling', () => {
  writeWeek();
  const result = check('10', { BREAK_CHECK: 'ci-queue' });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('::warning title=ci-queue::Manual proof run');
});

test("Fast's median above its ceiling fails the check once for the week, whatever single runs took", () => {
  writeRuns('pull_request', [11, 12, 13]);
  writeJobs(11, [], [ranJob(540)]);
  writeJobs(12, [], [ranJob(600)]);
  // One slow run and a failed one, which ends early, say nothing about the week.
  writeJobs(13, [], [ranJob(1500), ranJob(20, 'failure')]);
  const within = check('10');
  expect(within.status).toBe(0);
  expect(readFileSync(join(stub, 'summary'), 'utf8')).toContain(
    'Fast passed in 3 pull request jobs, with a p50 of 10 min and a p90 of 25 min.',
  );
  writeJobs(12, [], [ranJob(660)]);
  const grown = check('10');
  expect(grown.status).toBe(1);
  expect(grown.stdout).toContain(
    "::error title=ci-queue::Fast took longer than 10 min at p50 of this week's pull request jobs: 11 min.",
  );
  expect(grown.stdout).not.toContain('waited longer');
});

test("a browser shard of main's full runs above its ceiling fails the check by name, even when its timeout ended it", () => {
  writeRuns('full_run', [31, 32]);
  writeJobs(
    31,
    [],
    [ranJob(2280, 'success', 'Full run / Browser 3'), ranJob(9000, 'success', 'Full run / Midnight wait')],
  );
  writeJobs(32, [], [ranJob(540, 'success', 'Full run / Browser 10')]);
  const within = check('10');
  expect(within.stderr).toBe('');
  expect(within.status).toBe(0);
  expect(readFileSync(join(stub, 'summary'), 'utf8')).toContain(
    'The longest browser shard of the full runs of main took 38 min (Browser 3).',
  );
  writeJobs(32, [], [ranJob(2700, 'cancelled', 'Full run / Browser 10')]);
  const grown = check('10');
  expect(grown.status).toBe(1);
  expect(grown.stdout).toContain(
    '::error title=ci-queue::Browser 10 took 45 min in a full run of main this week, above 38 min',
  );
  expect(grown.stdout).toContain('refresh lib/testing/selection/group-durations.json');
});

test("the full runs of the nightly and the release count, because they run main's every shard too", () => {
  writeRuns('nightly', [41]);
  writeJobs(41, [], [ranJob(2440, 'success', 'Full run / Browser 9')]);
  const nightly = check('10');
  expect(nightly.status).toBe(1);
  expect(nightly.stdout).toContain('Browser 9 took 40.7 min in a full run of main this week');
  writeRuns('release', [51]);
  writeJobs(51, [], [ranJob(2600, 'success', 'Full run / Browser 8')]);
  expect(check('10').stdout).toContain('Browser 8 took 43.4 min in a full run of main this week');
});

test('one second over a ceiling fails, and the ceiling itself passes', () => {
  writeRuns('pull_request', [11]);
  writeRuns('full_run', [31]);
  const measured = (fast: number, browser: number) => {
    writeJobs(11, [], [ranJob(fast)]);
    writeJobs(31, [], [ranJob(browser, 'success', 'Full run / Browser 10')]);
    return check('10');
  };
  expect(measured(600, 2280).status).toBe(0);
  const fast = measured(601, 2280);
  expect(fast.status).toBe(1);
  expect(fast.stdout).toContain("at p50 of this week's pull request jobs: 10.1 min.");
  const browser = measured(600, 2281);
  expect(browser.status).toBe(1);
  expect(browser.stdout).toContain('Browser 10 took 38.1 min');
});

test('an even number of Fast jobs is judged by the mean of the middle two', () => {
  writeRuns('pull_request', [11]);
  writeJobs(11, [], [ranJob(540), ranJob(780)]);
  const result = check('10');
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("at p50 of this week's pull request jobs: 11 min.");
});

test('a week over all three ceilings names each of them', () => {
  writeRuns('pull_request', [11]);
  writeJobs(11, [660, 660, 660], [ranJob(660)]);
  writeRuns('full_run', [31]);
  writeJobs(31, [], [ranJob(2700, 'cancelled', 'Full run / Browser 10')]);
  const result = check('10');
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('longer for a runner than 10 min at p90: pull requests 11 min.');
  expect(result.stdout).toContain('Fast took longer than 10 min');
  expect(result.stdout).toContain('Browser 10 took 45 min');
});

test('a busy week is read as a random sample, which leaves requests for the other workflows and still sees slow jobs that recur', () => {
  const runs = Array.from({ length: 501 }, (_, index) => 1000 + index);
  writeRuns('pull_request', runs);
  // Two of three runs are slow, so every third run alone would read as fast.
  for (const [index, run] of runs.entries()) writeJobs(run, [], [ranJob(index % 3 === 0 ? 480 : 840)]);
  const result = check('10');
  expect(result.stdout).toContain('Fast took longer than 10 min');
  expect(readFileSync(join(stub, 'summary'), 'utf8')).toContain('| Pull requests | 250 of 501 | 250 |');
  const asked = readFileSync(join(stub, 'requests'), 'utf8').trim().split('\n').map(Number);
  expect(asked).toHaveLength(250);
  expect(runs).toEqual(expect.arrayContaining([...new Set(asked)]));
  expect(new Set(asked).size).toBe(250);
});
