import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changesOnlyRows, REGISTRY_ROWS } from './ci-plan';

/**
 * The changed registries whose change stays inside their rows (`changesOnlyRows`). A registry that is
 * new, gone or unreadable at either end is no row change.
 */
export function registryRowChanges(
  files: readonly string[],
  read: { before: (file: string) => string; after: (file: string) => string },
): string[] {
  return files.filter((file) => {
    if (!REGISTRY_ROWS[file]) return false;
    try {
      return changesOnlyRows(file, read.before(file), read.after(file));
    } catch {
      return false;
    }
  });
}

/**
 * The row changes among a checkout's changed files: `mergeBase` against the working tree. Main ran
 * the logic at the merge base, so the comparison holds for a change measured from a report too.
 * Without a merge base every registry counts as changed logic, which selects more.
 */
export function branchRowChanges(
  repository: string,
  files: readonly string[],
  mergeBase: string | undefined,
): string[] {
  if (mergeBase === undefined) return [];
  return registryRowChanges(files, {
    before: (file) =>
      execFileSync('git', ['show', `${mergeBase}:${file}`], {
        cwd: repository,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    after: (file) => readFileSync(join(repository, file), 'utf8'),
  });
}
