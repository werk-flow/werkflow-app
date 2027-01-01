import { describe, expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertWorkspaceTestLock, withWorkspaceTestLock, workspaceTestLockPath } from './workspace-test-lock';
import { temporaryDirectory } from '../temporary-directory';

describe('workspace test operation ownership', () => {
  test('a run whose lock another run now owns fails and leaves that lock in place', async () => {
    const repositoryRoot = temporaryDirectory('werkflow-release-lock-');
    const path = workspaceTestLockPath(repositoryRoot);
    await expect(
      withWorkspaceTestLock({ operation: 'first run', repositoryRoot }, async () =>
        writeFileSync(path, JSON.stringify({ token: 'another run' })),
      ),
    ).rejects.toThrow('ownership changed');
    expect(existsSync(path)).toBe(true);
  });
  test('a failed run reports its own failure and leaves the lock of another run in place', async () => {
    const repositoryRoot = temporaryDirectory('werkflow-release-lock-');
    const path = workspaceTestLockPath(repositoryRoot);
    const failure = new Error('Original operation failed');
    const reported = spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        withWorkspaceTestLock({ operation: 'failed run', repositoryRoot }, async () => {
          writeFileSync(path, JSON.stringify({ token: 'another run' }));
          throw failure;
        }),
      ).rejects.toBe(failure);
      expect(reported).toHaveBeenCalled();
      expect(existsSync(path)).toBe(true);
    } finally {
      reported.mockRestore();
    }
  });
  test('never reacquires missing or corrupt declared inherited ownership', async () => {
    const repositoryRoot = temporaryDirectory('werkflow-inherited-lock-');
    const path = workspaceTestLockPath(repositoryRoot);
    const previousToken = process.env.WERKFLOW_TEST_LOCK_TOKEN;
    const previousPath = process.env.WERKFLOW_TEST_LOCK_PATH;
    let executed = false;
    try {
      process.env.WERKFLOW_TEST_LOCK_TOKEN = 'inherited';
      process.env.WERKFLOW_TEST_LOCK_PATH = path;
      for (const source of [null, '{partial', 'null']) {
        if (source !== null) {
          mkdirSync(join(path, '..'), { recursive: true });
          writeFileSync(path, source);
        }
        await expect(
          withWorkspaceTestLock({ operation: 'inherited child', repositoryRoot }, async () => {
            executed = true;
          }),
        ).rejects.toMatchObject({
          message: expect.stringContaining('active workspace lock'),
          cause: expect.any(Error),
        } satisfies Record<string, unknown>);
      }
      expect(executed).toBe(false);
    } finally {
      if (previousToken === undefined) delete process.env.WERKFLOW_TEST_LOCK_TOKEN;
      else process.env.WERKFLOW_TEST_LOCK_TOKEN = previousToken;
      if (previousPath === undefined) delete process.env.WERKFLOW_TEST_LOCK_PATH;
      else process.env.WERKFLOW_TEST_LOCK_PATH = previousPath;
    }
  });
  test('holds the lock while an async battery is pending and releases after failure', async () => {
    const repositoryRoot = temporaryDirectory('werkflow-operation-lock-');
    await expect(
      withWorkspaceTestLock({ operation: 'first battery', repositoryRoot }, async () => {
        assertWorkspaceTestLock(repositoryRoot);
        await Promise.resolve();
        await expect(
          withWorkspaceTestLock({ operation: 'competing cleanup', repositoryRoot }, async () => undefined),
        ).rejects.toThrow('Another workspace operation');
        throw new Error('child failed');
      }),
    ).rejects.toThrow('child failed');
    expect(existsSync(workspaceTestLockPath(repositoryRoot))).toBe(false);
    await withWorkspaceTestLock({ operation: 'next battery', repositoryRoot }, async () =>
      assertWorkspaceTestLock(repositoryRoot),
    );
    expect(() => assertWorkspaceTestLock(repositoryRoot)).toThrow('active workspace lock');
  });

  // werk-flow/werkflow-app#763: a Boat run killed after SIGTERM left its lock, and only a manual delete helped.
  test("a killed owner's lock is never taken over, and the refusal names the command that releases it", async () => {
    const repositoryRoot = temporaryDirectory('werkflow-dead-lock-');
    mkdirSync(join(repositoryRoot, '.agent-logs'), { recursive: true });
    const ended = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' });
    writeFileSync(
      workspaceTestLockPath(repositoryRoot),
      JSON.stringify({
        token: 'killed',
        processId: Number(ended.stdout),
        operation: 'verification on Boat',
        startedAt: '2026-11-29T10:00:00Z',
      }),
    );
    await expect(
      withWorkspaceTestLock({ operation: 'next verification', repositoryRoot }, async () => undefined),
    ).rejects.toThrow('test:runs release-lock');
  });
});
