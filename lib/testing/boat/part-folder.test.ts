// Rule test: the worktree of a further part of a split Boat plan gets a path that gives the PR
// checkout's port, so its copy of the PR checkout's .env.local is the one the machine expects.
// check:changed scans scripts/boat/part-folder.ts
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { workspacePorts } from '../runner/app-port';
import { temporaryDirectory } from '../temporary-directory';

const SCRIPT = resolve(import.meta.dir, '../../../scripts/boat/part-folder.ts');

const partFolder = (checkout: string, prefix: string) =>
  spawnSync(process.execPath, [SCRIPT, prefix], { cwd: checkout, encoding: 'utf8' });

test('each further part gets an empty folder of its own with the port of the PR checkout', () => {
  const checkout = temporaryDirectory('pr-checkout-');
  writeFileSync(join(checkout, '.git'), '');
  const parent = temporaryDirectory('parts-');

  const folders = [1, 2].map(() => {
    const { status, stdout, stderr } = partFolder(checkout, join(parent, '2347-part'));
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
    return stdout.trim();
  });

  expect(new Set(folders).size).toBe(2);
  expect(readdirSync(parent)).toHaveLength(2);
  for (const folder of folders) {
    expect(readdirSync(folder)).toEqual([]);
    writeFileSync(join(folder, '.git'), '');
    expect(workspacePorts(folder)).toEqual(workspacePorts(checkout));
  }
});

test('the main checkout is refused and leaves no folder', () => {
  const checkout = temporaryDirectory('main-checkout-');
  mkdirSync(join(checkout, '.git'));
  const parent = temporaryDirectory('parts-');

  const { status, stderr } = partFolder(checkout, join(parent, 'part'));

  expect(status).toBe(1);
  expect(stderr).toContain('run this in a linked worktree');
  expect(readdirSync(parent)).toEqual([]);
});
