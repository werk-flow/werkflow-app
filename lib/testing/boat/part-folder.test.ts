// Rule test: the worktree of a further part of a split Boat plan gets a path that gives the PR
// checkout's port, so its copy of the PR checkout's .env.local is the one the machine expects.
import { expect, test } from 'bun:test';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { workspacePorts } from '../runner/app-port';
import { temporaryDirectory } from '../temporary-directory';
import { makePartFolder } from './part-folder';

test('each further part gets an empty folder of its own with the port of the PR checkout', () => {
  const checkout = temporaryDirectory('pr-checkout-');
  writeFileSync(join(checkout, '.git'), '');
  const parent = temporaryDirectory('parts-');

  const folders = [1, 2].map(() => makePartFolder(checkout, join(parent, '2347-part')));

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

  expect(() => makePartFolder(checkout, join(parent, 'part'))).toThrow('run this in a linked worktree');
  expect(readdirSync(parent)).toEqual([]);
});
