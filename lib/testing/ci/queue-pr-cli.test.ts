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
  file = { filename: 'lib/example.ts' },
  stack = null,
  results = [],
  frontBuildStartedAt,
  afterWait = {},
}: {
  position?: number;
  reason?: string;
  /** The `gh` command or mutation that fails. */
  failing?: string;
  /** The PR's one changed file, as GitHub lists it. */
  file?: { filename: string; previous_filename?: string };
  stack?: { size: number } | null;
  /** GitHub's answers for a stacked entry: first to the request, then to each read of its result. */
  results?: unknown[];
  frontBuildStartedAt?: string;
  /** What GitHub answers differently about the PR from the second read on. */
  afterWait?: { isDraft?: boolean };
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
  const headCommit = frontBuildStartedAt && { checkSuites: { nodes: [{ createdAt: frontBuildStartedAt }] } };
  const mergeQueue = { entries: { totalCount: 0, nodes: headCommit ? [{ headCommit }] : [] } };
  const answer = (pull: typeof pullRequest) =>
    JSON.stringify({ data: { repository: { pullRequest: pull, mergeQueue } } });
  const writes = join(stub, 'writes');
  writeFileSync(writes, '');
  const answers = join(stub, 'answers');
  writeFileSync(answers, results.map((result) => `${JSON.stringify(result)}\n`).join(''));
  writeFileSync(
    join(stub, 'gh'),
    `#!/bin/sh
case "$*" in
  *query=query*)
    if [ -e "$WRITES.read" ]; then echo "$PULL_AFTER_WAIT"; else echo "$PULL"; fi
    : > "$WRITES.read"
    ;;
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
  // Each wait then ends at once and leaves its length.
  const waits = join(stub, 'waits');
  writeFileSync(waits, '');
  const noWait = join(stub, 'no-wait.ts');
  writeFileSync(
    noWait,
    `import { appendFileSync } from 'node:fs';
Bun.sleep = async (length) => appendFileSync(${JSON.stringify(waits)}, length + '\\n');`,
  );
  const args = [
    '--preload',
    noWait,
    'scripts/ci/queue-pr.ts',
    '442',
    ...(reason ? ['--reason', reason] : []),
  ];
  const env = {
    NODE_ENV: 'test',
    PATH: stub,
    // Bun keeps its compiled files there; without them each start takes twice as long.
    HOME: homedir(),
    FILES: JSON.stringify([[file]]),
    WRITES: writes,
    ANSWERS: answers,
    FAILING: failing,
    PULL: answer(pullRequest),
    PULL_AFTER_WAIT: answer({ ...pullRequest, ...afterWait }),
  } as const;
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', env });
  return { ...result, writes: readFileSync(writes, 'utf8'), waits: readFileSync(waits, 'utf8') };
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

test('text far back in the queue leaves it and enters at the front, without a comment', () => {
  const result = runQueue({ position: 7, file: { filename: 'docs/README.md' } });
  expect(result.status).toBe(0);
  // GitHub refuses a PR that is still queued.
  expect(result.writes).toMatch(/dequeuePullRequest[^]*enqueuePullRequest[^]*jump: true/);
  expect(result.writes).not.toContain('pr comment');
});

test('code renamed to text keeps its place', () => {
  const file = { filename: 'docs/README.md', previous_filename: 'lib/example.ts' };
  const result = runQueue({ position: 7, file });
  expect(result.status).toBe(0);
  expect(result.writes).toBe('');
});

test('queued code keeps its place without any write', () => {
  const result = runQueue({ position: 3 });
  expect(result.status).toBe(0);
  expect(result.writes).toBe('');
  expect(result.stdout).toContain('position 3');
});

test('a queued stacked PR keeps its place: a reason is refused, and text stays where it is', () => {
  const jump = runQueue({ position: 3, reason: 'Repairs main', stack: { size: 2 } });
  expect(jump.status).toBe(1);
  expect(jump.stderr).toContain('dissolve its stack first');
  expect(jump.writes).toBe('');
  const text = runQueue({ position: 7, file: { filename: 'docs/README.md' }, stack: { size: 2 } });
  expect(text.status).toBe(0);
  expect(text.stdout).toContain('position 7');
  expect(text.writes).toBe('');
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

test('a PR that becomes a draft while its jump waits is refused, and nothing was written before', () => {
  const result = runQueue({
    position: 3,
    reason: 'Repairs main',
    frontBuildStartedAt: '2026-01-01T00:00:00Z',
    afterWait: { isDraft: true },
  });
  expect(result.stdout).toContain('#442 waits');
  // The refusal came with the second read, not after the longest wait.
  expect(result.waits).toBe('60000\n');
  expect(result.writes).toBe('');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('not open and ready for review');
});
