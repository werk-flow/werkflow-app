import { describe, expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertWorkspaceTestLock, withWorkspaceTestLock, workspaceTestLockPath } from './workspace-test-lock';
import { temporaryDirectory } from '../temporary-directory';

describe('workspace test operation ownership', () => {
  test('preserves the operation failure while reporting a secondary release failure', async () => {
    const repositoryRoot = temporaryDirectory('werkflow-release-lock-');
    const failure = new Error('Original operation failed');
    const reported = spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        withWorkspaceTestLock({ operation: 'failed operation', repositoryRoot }, async () => {
          writeFileSync(workspaceTestLockPath(repositoryRoot), JSON.stringify({ token: 'changed' }));
          throw failure;
        }),
      ).rejects.toBe(failure);
      expect(reported).toHaveBeenCalled();
      await expect(
        withWorkspaceTestLock(
          { operation: 'successful operation', repositoryRoot: join(repositoryRoot, 'success') },
          async () => {
            writeFileSync(
              workspaceTestLockPath(join(repositoryRoot, 'success')),
              JSON.stringify({ token: 'changed' }),
            );
          },
        ),
      ).rejects.toThrow('ownership changed');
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
  test('loads the shared lock through the actual Playwright CommonJS test loader', async () => {
    const repositoryRoot = join(import.meta.dir, '../../..');
    const child = Bun.spawn(
      [
        process.execPath,
        'x',
        'playwright',
        'test',
        '--list',
        '--config',
        'tests/ui-contracts/playwright.config.ts',
        '--reporter=list',
        // One spec is enough to load the lock; transforming all of them took most of the test's time.
        'controls\\.spec\\.ts$',
      ],
      {
        cwd: repositoryRoot,
        stdout: 'pipe',
        stderr: 'pipe',
        // Playwright keeps its transform cache in TMPDIR unless told otherwise; this one is removed after the test.
        env: { ...process.env, PWTEST_CACHE_DIR: temporaryDirectory('playwright-transform-cache-') },
      },
    );
    const [code, output, errors] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect({ code, errors }).toEqual({ code: 0, errors: '' });
    expect(output).toContain('controls.spec.ts:');
  });
  test('allows an inherited child without releasing its parent operation lock', async () => {
    const repositoryRoot = temporaryDirectory('werkflow-child-lock-');
    await withWorkspaceTestLock({ operation: 'server preparation', repositoryRoot }, async () => {
      const moduleUrl = pathToFileURL(join(import.meta.dir, 'workspace-test-lock.ts')).href;
      const child = Bun.spawn(
        [
          process.execPath,
          '-e',
          `import { withWorkspaceTestLock } from ${JSON.stringify(moduleUrl)}; await withWorkspaceTestLock({ operation: 'nested build', repositoryRoot: ${JSON.stringify(repositoryRoot)} }, async () => {});`,
        ],
        { stdout: 'pipe', stderr: 'pipe', env: process.env },
      );
      const code = await child.exited;
      const errors = await new Response(child.stderr).text();
      expect({ code, errors }).toEqual({ code: 0, errors: '' });
      assertWorkspaceTestLock(repositoryRoot);
      expect(existsSync(workspaceTestLockPath(repositoryRoot))).toBe(true);
    });
    expect(existsSync(workspaceTestLockPath(repositoryRoot))).toBe(false);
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
