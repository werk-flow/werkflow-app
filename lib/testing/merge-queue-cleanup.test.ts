// Outdated merge queue runs are cancelled; live and landed ones never
// (.github/workflows/merge-queue-cleanup.yml).
import { beforeEach, expect, test } from 'bun:test';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWorkflow } from './ci-workflow';
import { temporaryDirectory } from './temporary-directory';

const cleanup = readWorkflow('merge-queue-cleanup.yml');

// Answers like gh: `--jq` runs through real jq. An answer file holds JSON; without one the call
// fails like GitHub's 404, and one that says HTTP 502 fails with that.
const GH_STUB = `#!/usr/bin/env bash
echo "$*" >> "$STUB/gh.calls"
filter=.
previous=
for argument in "$@"; do
  if test "$previous" = --jq; then filter="$argument"; fi
  previous="$argument"
done
answer() {
  if ! test -e "$STUB/$1"; then echo 'gh: Not Found (HTTP 404)' >&2; exit 1; fi
  if grep -q '^HTTP 502' "$STUB/$1"; then echo 'gh: Bad Gateway (HTTP 502)' >&2; exit 1; fi
  jq -r "$filter" "$STUB/$1"
}
case "$*" in
  *'/actions/workflows/7/runs?event=merge_group'*) answer runs.json ;;
  *'/git/ref/heads/'*) name="$2"; answer "branch-\${name##*/}" ;;
  *'/compare/main...'*) name="$2"; answer "compare-\${name##*...}" ;;
  *'/actions/runs/1/cancel') answer cancel-1.json ;;
  *'/cancel') ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`;

type QueueRun = {
  id: number;
  status: string;
  sha: string;
  base?: string;
  branch?: string;
  position?: string;
};
let stub = '';

beforeEach(() => {
  stub = temporaryDirectory('merge-queue-cleanup-');
  writeFileSync(join(stub, 'gh'), GH_STUB);
  chmodSync(join(stub, 'gh'), 0o755);
  writeFileSync(join(stub, 'cancel-1.json'), '{}');
});

/** The queue's runs: `branch` is the answer for the run's queue branch, none means it is gone. */
function cancelledOf(runs: QueueRun[]): { cancelled: number[]; output: string; passed: boolean } {
  const list = runs.map(({ id, status, sha, base = 'main' }) => ({
    id,
    status,
    head_sha: sha,
    head_branch: `gh-readonly-queue/${base}/pr-${id}-${sha}`,
  }));
  writeFileSync(join(stub, 'runs.json'), JSON.stringify({ workflow_runs: list }));
  for (const { id, sha, branch, position } of runs) {
    if (branch) writeFileSync(join(stub, `branch-pr-${id}-${sha}`), branch);
    if (position)
      writeFileSync(
        join(stub, `compare-${sha}`),
        position.startsWith('HTTP') ? position : JSON.stringify({ status: position }),
      );
  }
  const run = cleanup.runStep('cleanup', 'Cancel outdated queue runs', {
    env: {
      PATH: `${stub}:${process.env.PATH}`,
      STUB: stub,
      GITHUB_REPOSITORY: 'owner/repo',
      GH_TOKEN: 'token',
      WORKFLOW_ID: '7',
    },
  });
  const calls = existsSync(join(stub, 'gh.calls')) ? readFileSync(join(stub, 'gh.calls'), 'utf8') : '';
  const cancelled = [...calls.matchAll(/--method POST repos\/owner\/repo\/actions\/runs\/(\d+)\/cancel/g)];
  return { cancelled: cancelled.map((match) => Number(match[1])), output: run.output, passed: run.passed };
}

test('only the start of a merge queue run starts it, one pass at a time', () => {
  expect(cleanup.at('on')).toEqual({
    workflow_run: { workflows: ['CI'], types: ['requested'], branches: ['gh-readonly-queue/**'] },
  });
  expect(cleanup.at('concurrency')).toEqual({ group: 'merge-queue-cleanup' });
});

test('it holds the least permissions, checks nothing out and reads every event field as data', () => {
  expect(cleanup.at('permissions')).toEqual({});
  expect(cleanup.at('jobs', 'cleanup', 'permissions')).toEqual({ actions: 'write', contents: 'read' });
  const steps = cleanup.at('jobs', 'cleanup', 'steps');
  expect(Array.isArray(steps) ? steps : []).toHaveLength(1);
  expect(cleanup.step('cleanup', 'Cancel outdated queue runs')).not.toHaveProperty('uses');
  expect(cleanup.text('jobs', 'cleanup', 'steps', 0, 'run')).not.toContain('${{');
});

test('a run whose queue branch is gone is cancelled, whether main moved on or not', () => {
  const { cancelled, passed } = cancelledOf([
    { id: 1, status: 'in_progress', sha: 'a1', position: 'diverged' },
    { id: 2, status: 'queued', sha: 'a2', position: 'ahead' },
  ]);
  expect({ cancelled, passed }).toEqual({ cancelled: [1, 2], passed: true });
});

test('a live, a landed and an ended run are never cancelled', () => {
  const { cancelled, passed } = cancelledOf([
    { id: 1, status: 'in_progress', sha: 'a1', branch: '{}', position: 'ahead' },
    { id: 2, status: 'in_progress', sha: 'a2', position: 'behind' },
    { id: 3, status: 'in_progress', sha: 'a3', position: 'identical' },
    { id: 4, status: 'completed', sha: 'a4', position: 'diverged' },
  ]);
  expect({ cancelled, passed }).toEqual({ cancelled: [], passed: true });
});

test('a run GitHub gives no clear answer for goes on, and the others are still judged', () => {
  const { cancelled, output, passed } = cancelledOf([
    { id: 1, status: 'in_progress', sha: 'a1', branch: 'HTTP 502', position: 'diverged' },
    { id: 2, status: 'in_progress', sha: 'a2', position: 'HTTP 502' },
    { id: 3, status: 'in_progress', sha: 'a3', position: 'diverged' },
  ]);
  expect({ cancelled, passed }).toEqual({ cancelled: [3], passed: true });
  expect(output).toContain('Run 1 could not be judged');
  expect(output).toContain('Run 2 could not be judged');
});

test('a refused cancel does not stop the pass', () => {
  writeFileSync(join(stub, 'cancel-1.json'), 'HTTP 502');
  const { cancelled, output, passed } = cancelledOf([
    { id: 1, status: 'in_progress', sha: 'a1', position: 'diverged' },
    { id: 2, status: 'in_progress', sha: 'a2', position: 'diverged' },
  ]);
  expect({ cancelled, passed }).toEqual({ cancelled: [1, 2], passed: true });
  expect(output).toContain('Run 1 could not be cancelled');
  expect(output).toContain('Cancelled run 2');
});

test("another base's queue is left alone, since the comparison is with main", () => {
  const { cancelled } = cancelledOf([
    { id: 1, status: 'in_progress', sha: 'a1', base: 'production', position: 'diverged' },
  ]);
  expect(cancelled).toEqual([]);
});

test('an unreadable run list fails the pass and cancels nothing', () => {
  writeFileSync(join(stub, 'gh'), GH_STUB.replace('answer runs.json', 'exit 1'));
  const { cancelled, passed } = cancelledOf([
    { id: 1, status: 'in_progress', sha: 'a1', position: 'diverged' },
  ]);
  expect({ cancelled, passed }).toEqual({ cancelled: [], passed: false });
});
