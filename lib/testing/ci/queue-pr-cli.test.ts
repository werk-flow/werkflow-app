import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';

function runQueue({
  position,
  reason,
  failEnqueue,
  filename = 'lib/example.ts',
}: {
  position?: number;
  reason?: string;
  failEnqueue?: boolean;
  filename?: string;
} = {}) {
  const stub = temporaryDirectory('queue-pr-');
  const pullRequest = {
    id: 'P1',
    state: 'OPEN',
    isDraft: false,
    headRefOid: 'read-head',
    changedFiles: 1,
    mergeQueueEntry: position ? { position } : null,
  };
  const writes = join(stub, 'writes');
  writeFileSync(writes, '');
  writeFileSync(
    join(stub, 'gh'),
    `#!/bin/sh
case "$*" in
  *query=query*) echo "$PULL" ;;
  *'/files?'*) echo "$FILES"  ;;
  *)
    echo "$*" >> "$WRITES"
    case "$*" in *enqueuePullRequest*) exit "$ENQUEUE_STATUS" ;; esac
    echo 'gh output'
    ;;
esac
`,
    { mode: 0o755 },
  );
  const result = spawnSync(
    process.execPath,
    ['scripts/ci/queue-pr.ts', '442', ...(reason ? ['--reason', reason] : [])],
    {
      encoding: 'utf8',
      env: {
        PATH: stub,
        FILES: JSON.stringify([[{ filename }]]),
        WRITES: writes,
        PULL: JSON.stringify({ data: { repository: { pullRequest } } }),
        ENQUEUE_STATUS: failEnqueue ? '1' : '0',
      },
    },
  );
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

test('text waiting behind another PR moves to the front without a comment', () => {
  const result = runQueue({ position: 2, filename: 'docs/README.md' });
  expect(result.status).toBe(0);
  expect(result.writes).toMatch(/dequeuePullRequest.*enqueuePullRequest.*jump: true/s);
  expect(result.writes).not.toContain('pr comment');
  expect(result.stdout.trim()).toBe('#442 text only, front.');
});

test('queued code keeps its place without any write', () => {
  const result = runQueue({ position: 3 });
  expect(result.status).toBe(0);
  expect(result.writes).toBe('');
  expect(result.stdout).toContain('position 3');
});

test('a jump pins the head and posts the reason after re-entry', () => {
  const result = runQueue({ position: 3, reason: 'Repairs main' });
  expect(result.status).toBe(0);
  expect(result.writes).toMatch(
    /dequeuePullRequest.*enqueuePullRequest.*expectedHeadOid: \$head, jump: true.*head=read-head.*pr comment 442.*Repairs main/s,
  );
  expect(result.stdout.trim().split('\n')).toHaveLength(1);
});

test('a failed re-entry reports the lost place and posts no reason', () => {
  const result = runQueue({ position: 3, reason: 'Repairs main', failEnqueue: true });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('left the queue and did not get back in');
  expect(result.writes).not.toContain('pr comment');
});
