// The weekly CI queue check (.github/scripts/ci-queue.sh) measures runner waits, job times and merge waits.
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
  *'graphql'*)
    echo "$*" > "$STUB/query"
    if [[ "$*" == *--paginate* ]]; then cat "$STUB/merges"; else head -n 1 "$STUB/merges"; fi ;;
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
  writeMerges([[]]);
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

/** gh api graphql --paginate writes one response per page. A null wait means no queue entry. */
function writeMerges(pages: (number | null)[][], issueCount = pages.flat().length) {
  let number = 0;
  const responses = pages.map((page) => {
    const nodes = page.map((wait) => ({
      number: ++number,
      mergedAt: at(0),
      timelineItems: { nodes: wait === null ? [] : [{ createdAt: at(-wait) }] },
    }));
    return JSON.stringify({ data: { search: { issueCount, nodes } } });
  });
  writeFileSync(join(stub, 'merges'), responses.join('\n'));
}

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
  return spawnSync('bash', [script, ceiling, '10', '38', '16', '180'], {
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

test('a failed jobs request fails the check instead of measuring fewer jobs', () => {
  writeWeek();
  writeFileSync(join(stub, 'broken'), '12\n');
  const result = check('10');
  expect(result.status).not.toBe(0);
  expect(result.stdout).not.toContain('ci-queue: ok');
  expect(readFileSync(join(stub, 'summary'), 'utf8')).toBe('');
  expect(requests(12)).toBe(3);
});

test('the proof run lowers the component and merge queue ceilings too', () => {
  writeWeek();
  writeRuns('nightly', [41]);
  writeJobs(41, [], [ranJob(60, 'success', 'Component contracts 1')]);
  writeMerges([[60]]);
  const result = check('10', { BREAK_CHECK: 'ci-queue' });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('::warning title=ci-queue::Manual proof run');
  expect(result.stdout).toContain('::error title=ci-queue::Component contracts 1 took 1 min');
  expect(result.stdout).toContain('::error title=ci-queue::Merge queue p90 was 1 min');
});

test('a week over the runner, Fast and browser ceilings names each of them', () => {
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
