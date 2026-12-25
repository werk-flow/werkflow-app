// Rule test: a checkout and CI call the same registry changes row-only.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { changedSince } from '../../../scripts/ci/selection';
import { temporaryDirectory } from '../temporary-directory';
import { branchRowChanges } from './row-changes';

const LISTS = 'lib/testing/selection/sql-file-lists.ts';
const REGISTRY = 'lib/testing/selection/test-groups.ts';
const lists = (files: string) => `export const OFFER_SQL_FILES: readonly string[] = [${files}];\n`;
const registry = (rows: string, logic: string) =>
  `const sqlDefinitions: readonly string[] = [${rows}];\nexport function kind(): string {\n  return ${logic};\n}\n`;

function checkout() {
  const repository = temporaryDirectory('row-changes-');
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: repository, encoding: 'utf8' });
  const write = (file: string, source: string) => writeFileSync(join(repository, file), source);
  const commit = (): string => {
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'change');
    return git('rev-parse', 'HEAD').trim();
  };
  git('init', '-q');
  mkdirSync(join(repository, 'lib/testing/selection'), { recursive: true });
  write(LISTS, lists("'offers.sql'"));
  write(REGISTRY, registry("'offers'", "'sql'"));
  return { repository, git, write, commit, base: commit() };
}

test('a checkout names the same row-only registries as CI, before and after the commit', () => {
  const { repository, git, write, commit, base } = checkout();
  const files = [LISTS, REGISTRY];
  write(LISTS, lists("'offers.sql', 'visits.sql'"));
  write(REGISTRY, registry("'offers', 'visits'", "'sql'"));
  expect(branchRowChanges(repository, files, base)).toEqual(files);
  const rows = commit();
  expect(branchRowChanges(repository, files, base)).toEqual(files);
  expect(changedSince(git, base, rows)?.rowChanges).toEqual(files);

  write(REGISTRY, registry("'offers', 'visits'", "'ui'"));
  expect(branchRowChanges(repository, files, base)).toEqual([LISTS]);
  const logic = commit();
  expect(changedSince(git, base, logic)?.rowChanges).toEqual([LISTS]);
});

test('a registry that is gone or new, or a branch without a merge base, is no row change', () => {
  const { repository, git, write, commit, base } = checkout();
  expect(branchRowChanges(repository, [LISTS], undefined)).toEqual([]);
  rmSync(join(repository, LISTS));
  expect(branchRowChanges(repository, [LISTS], base)).toEqual([]);
  const gone = commit();
  expect(changedSince(git, base, gone)?.rowChanges).toEqual([]);
  write(LISTS, lists("'offers.sql'"));
  expect(branchRowChanges(repository, [LISTS], gone)).toEqual([]);
});
