import { expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  StackHeldError,
  readStackLockHolders,
  stackLockConflicts,
  stackLockDirectory,
  withStackLock,
} from './stack-lock';
import { holdOutsideMidnightWindow } from './group-schedule';
import { temporaryDirectory } from '../temporary-directory';

const holder = (token: string, mode: 'shared' | 'exclusive', startedAt: string) => ({
  token,
  processId: process.pid,
  mode,
  operation: token,
  workspace: '/work',
  startedAt,
});

function repository(): string {
  const directory = realpathSync(temporaryDirectory('werkflow-stack-lock-'));
  execFileSync('git', ['init', '--quiet'], { cwd: directory });
  return directory;
}

test('shared holders run together; an exclusive holder waits for all of them and for earlier exclusive ones', () => {
  const sharedA = holder('a', 'shared', '2026-10-25T10:00:00.000Z');
  const exclusiveB = holder('b', 'exclusive', '2026-10-25T10:01:00.000Z');
  const exclusiveC = holder('c', 'exclusive', '2026-10-25T10:02:00.000Z');
  const sharedD = holder('d', 'shared', '2026-10-25T10:03:00.000Z');
  expect(stackLockConflicts(sharedD, [sharedA])).toEqual([]);
  expect(stackLockConflicts(sharedD, [sharedA, exclusiveC]).map((h) => h.token)).toEqual(['c']);
  expect(stackLockConflicts(exclusiveB, [sharedA, exclusiveB, exclusiveC]).map((h) => h.token)).toEqual([
    'a',
  ]);
  expect(stackLockConflicts(exclusiveC, [exclusiveB, exclusiveC]).map((h) => h.token)).toEqual(['b']);
});

test('support groups across worktrees wait for one another but allow ordinary shared work', async () => {
  const root = repository();
  const directory = stackLockDirectory(root);
  mkdirSync(directory, { recursive: true });
  const company = {
    ...holder('company', 'shared', '2026-10-25T10:00:00.000Z'),
    operation: 'audit:visual:acceptance:company',
    support: true,
  };
  const path = join(directory, 'shared-company.json');
  writeFileSync(path, JSON.stringify(company));
  const shared = { mode: 'shared', repositoryRoot: root, wait: false } as const;
  const standalone = { ...shared, operation: 'audit:layout:standalone', support: true };
  await expect(withStackLock(standalone, async () => 'ran')).rejects.toThrow(company.operation);
  expect(await withStackLock({ ...shared, operation: 'golden:e5' }, async () => 'ran')).toBe('ran');
  expect(readStackLockHolders(directory)).toEqual([company]);
  rmSync(path);
  await withStackLock(standalone, async () => {
    const holders = readStackLockHolders(directory);
    expect(stackLockConflicts(company, holders)).toEqual(holders);
    expect(holders).toHaveLength(1);
    expect(stackLockConflicts(holder('reset', 'exclusive', company.startedAt), holders)).toEqual(holders);
  });
  expect(readStackLockHolders(directory)).toEqual([]);
});

test('a support group released inside the midnight window cannot launch until 00:10 Berlin', async () => {
  const localStack = { mode: 'shared', support: true, repositoryRoot: repository() } as const;
  const launches: Date[] = [];
  let now = new Date('2026-07-01T23:39:59+02:00');
  const start = () =>
    holdOutsideMidnightWindow({
      groupId: 'audit:layout:standalone',
      localStack,
      ci: true,
      signal: new AbortController().signal,
      now: () => now,
      log: () => expect.unreachable('CI logs no wait'),
      launch: async () => {
        launches.push(now);
      },
    });
  const { pending } = await withStackLock({ ...localStack, operation: 'company' }, async () => {
    const pending = start();
    now = new Date('2026-07-01T23:40:00+02:00');
    return { pending };
  });
  expect(await pending).toStartWith('harness, midnight start window:');
  expect(launches).toEqual([]);
  now = new Date('2026-07-02T00:10:00+02:00');
  await start();
  expect(launches).toEqual([now]);
});

test('support waiters break timestamp ties by token and yield to an exclusive hold', () => {
  const a = { ...holder('a', 'shared', '2026-10-25T10:00:00.000Z'), support: true, waitingForSupport: true };
  const b = { ...a, token: 'b' };
  const exclusive = holder('reset', 'exclusive', a.startedAt);
  expect(stackLockConflicts(a, [a, b])).toEqual([]);
  expect(stackLockConflicts(b, [a, b])).toEqual([a]);
  expect(stackLockConflicts(exclusive, [a, b])).toEqual([]);
  expect(stackLockConflicts(a, [exclusive])).toEqual([exclusive]);
});

test('two support groups queued together enter in order and release the stack', async () => {
  const repositoryRoot = repository();
  const directory = stackLockDirectory(repositoryRoot);
  const active: string[][] = [];
  const runs = await withStackLock({ mode: 'exclusive', operation: 'reset', repositoryRoot }, async () =>
    ['company', 'standalone'].map((operation) =>
      withStackLock({ mode: 'shared', support: true, operation, repositoryRoot }, async () => {
        const running = readStackLockHolders(directory).filter((entry) => !entry.waitingForSupport);
        active.push(running.map((entry) => entry.operation));
      }),
    ),
  );
  const queued = readStackLockHolders(directory);
  await Promise.all(runs);
  expect(queued).toHaveLength(2);
  const ordered = queued.sort(
    (a, b) => a.startedAt.localeCompare(b.startedAt) || a.token.localeCompare(b.token),
  );
  expect(active).toEqual(ordered.map((entry) => [entry.operation]));
  expect(readStackLockHolders(directory)).toEqual([]);
});

test('the holders of every worktree live in the shared git directory, and a dead holder is removed', () => {
  const root = repository();
  const directory = stackLockDirectory(root);
  expect(directory).toBe(join(root, '.git', 'werkflow-local-stack'));
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, 'exclusive-gone.json'),
    JSON.stringify({ ...holder('gone', 'exclusive', '2026-10-25T10:00:00.000Z'), processId: 2 ** 22 + 1 }),
  );
  expect(readStackLockHolders(directory)).toEqual([]);
  expect(readdirSync(directory)).toEqual([]);
});

test('a hold is visible while its operation runs, passes to its children and is released afterwards', async () => {
  const root = repository();
  const directory = stackLockDirectory(root);
  const seen = await withStackLock(
    { mode: 'exclusive', operation: 'outer', repositoryRoot: root },
    async (holdEnvironment) => {
      const holders = readStackLockHolders(directory).map((entry) => `${entry.mode}:${entry.operation}`);
      const child = execFileSync(
        process.execPath,
        [
          '-e',
          `const { withStackLock } = await import(${JSON.stringify(join(import.meta.dir, 'stack-lock.ts'))});
           await withStackLock({ mode: 'shared', operation: 'inner', repositoryRoot: ${JSON.stringify(root)} }, async () => console.log('inner ran'));`,
        ],
        { env: { ...process.env, ...holdEnvironment }, encoding: 'utf8' },
      );
      return [...holders, child.trim(), ...readStackLockHolders(directory).map((entry) => entry.operation)];
    },
  );
  expect(seen).toEqual(['exclusive:outer', 'inner ran', 'outer']);
  expect(readStackLockHolders(directory)).toEqual([]);
});

test('a shared holder waits behind a live exclusive holder until it leaves', async () => {
  const root = repository();
  const directory = stackLockDirectory(root);
  mkdirSync(directory, { recursive: true });
  const blocker = join(directory, 'exclusive-other.json');
  writeFileSync(blocker, JSON.stringify(holder('other', 'exclusive', '2026-10-25T10:00:00.000Z')));
  let entered = false;
  // The holder reports that it waits before its first pause.
  const waiting = Promise.withResolvers<string>();
  const report = spyOn(console, 'info').mockImplementation((message: string) => waiting.resolve(message));
  try {
    const pending = withStackLock(
      { mode: 'shared', operation: 'waiting', repositoryRoot: root },
      async () => {
        entered = true;
      },
    );
    expect(await waiting.promise).toContain('Waiting for the local stack: other (exclusive');
    expect(entered).toBe(false);
    rmSync(blocker);
    await pending;
  } finally {
    report.mockRestore();
  }
  expect(entered).toBe(true);
});

// The stack sync beside check:changed and the reset never queue behind a run (scripts/local-stack.ts).
test('a hold asked not to wait names the holders in its way and leaves no registration', async () => {
  const root = repository();
  const directory = stackLockDirectory(root);
  await withStackLock({ mode: 'shared', operation: 'a browser group', repositoryRoot: root }, async () => {
    const refused = withStackLock(
      { mode: 'exclusive', operation: 'stack sync', repositoryRoot: root, wait: false },
      async () => 'ran',
    );
    await expect(refused).rejects.toBeInstanceOf(StackHeldError);
    await expect(refused).rejects.toThrow('The local stack is held by a browser group.');
    expect(readStackLockHolders(directory).map((held) => held.operation)).toEqual(['a browser group']);
  });
  expect(
    await withStackLock(
      { mode: 'exclusive', operation: 'stack sync', repositoryRoot: root, wait: false },
      async () => 'ran',
    ),
  ).toBe('ran');
  expect(readStackLockHolders(directory)).toEqual([]);
});
