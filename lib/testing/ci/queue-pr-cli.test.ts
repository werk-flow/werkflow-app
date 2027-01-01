import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

function runQueue({
  position,
  reason,
  failing = 'nothing',
  stack = null,
  results = [],
}: {
  position?: number;
  reason?: string;
  /** The `gh` command or mutation that fails. */
  failing?: string;
  stack?: { size: number } | null;
  /** GitHub's answers for a stacked entry: first to the request, then to each read of its result. */
  results?: unknown[];
} = {}) {
  const stub = temporaryDirectory('queue-pr-');
  const pullRequest = {
    id: 'P1',
    state: 'OPEN',
    isDraft: false,
    baseRefName: 'main',
    stack,
    headRefOid: 'read-head',
    changedFiles: 1,
    mergeQueueEntry: position ? { position } : null,
  };
  const mergeQueue = { entries: { totalCount: 0, nodes: [] } };
  const writes = join(stub, 'writes');
  writeFileSync(writes, '');
  const answers = join(stub, 'answers');
  writeFileSync(answers, results.map((result) => `${JSON.stringify(result)}\n`).join(''));
  writeFileSync(
    join(stub, 'gh'),
    `#!/bin/sh
case "$*" in
  *query=query*) echo "$PULL" ;;
  *'/files?'*) echo "$FILES"  ;;
  *)
    echo "$*" >> "$WRITES"
    case "$*" in *" $FAILING "* | *" $FAILING("*) exit 1 ;; esac
    case "$*" in
      *merge-async*)
        { read -r answer; while read -r line; do echo "$line"; done > "$ANSWERS.rest"; } < "$ANSWERS"
        echo "$answer"
        while read -r line; do echo "$line"; done < "$ANSWERS.rest" > "$ANSWERS"
        ;;
      *) echo 'gh output' ;;
    esac
    ;;
esac
`,
    { mode: 0o755 },
  );
  const args = ['442', ...(reason ? ['--reason', reason] : [])];
  const env = {
    NODE_ENV: 'test',
    PATH: stub,
    // Bun keeps its compiled files there; without them each start takes twice as long.
    HOME: homedir(),
    FILES: JSON.stringify([[{ filename: 'lib/example.ts' }]]),
    WRITES: writes,
    ANSWERS: answers,
    FAILING: failing,
    PULL: JSON.stringify({ data: { repository: { pullRequest, mergeQueue } } }),
  } as const;
  const result = spawnSync(process.execPath, ['scripts/ci/queue-pr.ts', ...args], { encoding: 'utf8', env });
  return { ...result, writes: readFileSync(writes, 'utf8') };
}

test('ordinary entry pins the head read from GitHub', () => {
  const result = runQueue();
  expect(result.status).toBe(0);
  expect(result.writes.trim().split(' ')).toEqual([
    'pr',
    'merge',
    '442',
    '--squash',
    '--auto',
    '--match-head-commit',
    'read-head',
    '-R',
    'werk-flow/werkflow-app',
  ]);
  expect(result.stdout.trim()).toMatch(/^#442 .*ordinary place\.$/);
});

const pending = { status: 'pending', details: { message: 'Pending', uuid: 'U1' } };
const enqueued = { status: 'enqueued', details: { message: 'Added to the merge queue' } };

test('a stacked PR takes its ordinary place at the read head once GitHub confirms it', () => {
  const result = runQueue({ stack: { size: 2 }, results: [pending, pending, enqueued] });
  expect(result.status).toBe(0);
  const request =
    'api -X PUT repos/werk-flow/werkflow-app/pulls/442/merge-async -f sha=read-head -f merge_action=merge_queue -F bypass_rules=false';
  const readResult = 'api repos/werk-flow/werkflow-app/pulls/442/merge-async/U1';
  expect(result.writes.trim().split('\n')).toEqual([request, readResult, readResult]);
  expect(result.stdout.trim()).toMatch(/^#442 .*ordinary place\.$/);
});

test('a stacked PR that GitHub cannot queue fails with the reason', () => {
  const failed = { status: 'failed', details: { message: 'Check is not green' } };
  const result = runQueue({ stack: { size: 2 }, results: [pending, failed] });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('Check is not green');
  expect(result.stdout).toBe('');
});

test('queued code keeps its place without any write', () => {
  const result = runQueue({ position: 3 });
  expect(result.status).toBe(0);
  expect(result.writes).toBe('');
  expect(result.stdout).toContain('position 3');
});

test('a jump posts its reason, then leaves the queue and enters it with the read head', () => {
  const result = runQueue({ position: 3, reason: 'Repairs main' });
  expect(result.status).toBe(0);
  expect(result.writes).toMatch(
    /pr comment 442[^]*Repairs main[^]*dequeuePullRequest[^]*enqueuePullRequest[^]*expectedHeadOid: \$head, jump: true[^]*head=read-head/,
  );
  expect(result.stdout.trim().split('\n')).toHaveLength(1);
});

test.each(['dequeuePullRequest', 'enqueuePullRequest'])(
  'a failed %s says that the place may be lost',
  (failing) => {
    const result = runQueue({ position: 3, reason: 'Repairs main', failing });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('#442 may be out of the queue');
  },
);

test('a reason that GitHub refuses moves nothing', () => {
  const result = runQueue({ position: 3, reason: 'Repairs main', failing: 'comment' });
  expect(result.status).not.toBe(0);
  expect(result.writes).not.toContain('PullRequest');
});
