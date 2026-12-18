import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertWorkspaceTestLock,
  releaseDeadWorkspaceLock,
  withWorkspaceTestLock,
  workspaceTestLockPath,
} from './workspace-test-lock';
import { temporaryDirectory } from '../temporary-directory';

// werk-flow/werkflow-app#763: a Boat run killed after SIGTERM left its lock, and only a manual delete helped.
test('releases only the lock of an owner that no longer runs, one recovery at a time', async () => {
  const repositoryRoot = temporaryDirectory('werkflow-dead-lock-');
  const path = workspaceTestLockPath(repositoryRoot);
  mkdirSync(join(repositoryRoot, '.agent-logs'), { recursive: true });
  const owner = (processId: number) =>
    JSON.stringify({
      token: 'killed',
      processId,
      operation: 'verification on Boat',
      startedAt: '2026-11-29T10:00:00Z',
    });
  writeFileSync(path, owner(process.pid));
  expect(() => releaseDeadWorkspaceLock(repositoryRoot)).toThrow('still runs');
  const ended = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' });
  writeFileSync(path, owner(Number(ended.stdout)));
  writeFileSync(`${path}.release`, '');
  expect(() => releaseDeadWorkspaceLock(repositoryRoot)).toThrow('Another release');
  expect(existsSync(path)).toBe(true);
  rmSync(`${path}.release`);
  expect(releaseDeadWorkspaceLock(repositoryRoot)).toContain('"verification on Boat"');
  await withWorkspaceTestLock({ operation: 'next verification', repositoryRoot }, async () =>
    assertWorkspaceTestLock(repositoryRoot),
  );
  expect(existsSync(path)).toBe(false);
});
