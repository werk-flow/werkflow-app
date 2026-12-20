// Rule test: a checkout without a passed report selects from its whole branch, committed or not,
// so a clean tree verified after its commit still selects the groups that commit touched.
import { expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { branchInputChanges } from './branch-changes';
import { temporaryDirectory } from '../temporary-directory';

function branch() {
  const repository = temporaryDirectory('branch-changes-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repository });
  const commit = (message: string) =>
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', message);
  git('init', '-q');
  mkdirSync(join(repository, 'lib'));
  mkdirSync(join(repository, 'docs'));
  writeFileSync(join(repository, 'lib', 'main.ts'), 'export {};\n');
  git('add', '.');
  commit('main');
  return { repository, git, commit };
}

const inputs = { 'lib/main.ts': 'a', 'lib/jobs.ts': 'b', 'lib/edited.ts': 'c', 'lib/new.ts': 'd' };

test("a clean tree's committed changes since the merge base with origin/main are selected", () => {
  const { repository, git, commit } = branch();
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(repository, 'lib', 'jobs.ts'), 'export const jobs = 1;\n');
  writeFileSync(join(repository, 'docs', 'note.md'), 'A note.\n');
  git('add', '.');
  commit('branch');
  expect(execFileSync('git', ['status', '--porcelain'], { cwd: repository, encoding: 'utf8' })).toBe('');
  expect(branchInputChanges(repository, inputs)).toEqual(['lib/jobs.ts']);

  writeFileSync(join(repository, 'lib', 'edited.ts'), 'export {};\n');
  git('add', 'lib/edited.ts');
  writeFileSync(join(repository, 'lib', 'new.ts'), 'export {};\n');
  expect(branchInputChanges(repository, inputs).sort()).toEqual([
    'lib/edited.ts',
    'lib/jobs.ts',
    'lib/new.ts',
  ]);
});

test('without origin/main it says so and selects from the changes since HEAD', () => {
  const { repository, git, commit } = branch();
  writeFileSync(join(repository, 'lib', 'jobs.ts'), 'export const jobs = 1;\n');
  git('add', '.');
  commit('branch');
  writeFileSync(join(repository, 'lib', 'new.ts'), 'export {};\n');
  const warned: unknown[] = [];
  const warn = spyOn(console, 'warn').mockImplementation((line: unknown) => {
    warned.push(line);
  });
  try {
    expect(branchInputChanges(repository, inputs)).toEqual(['lib/new.ts']);
  } finally {
    warn.mockRestore();
  }
  expect(warned).toEqual([expect.stringContaining('[verify] No merge base with origin/main')]);
});
