import { execFileSync } from 'node:child_process';
import { isChangedCheckFile } from './changed-check';

/** Tracked paths with a file on disk. Deleted paths and submodule directories have no file to read. */
export function trackedFiles(repositoryRoot: string, ...paths: string[]): string[] {
  const listed = execFileSync('git', ['ls-files', '--deduplicate', '-z', '--', ...paths], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return listed.split('\0').filter((file) => file && isChangedCheckFile(repositoryRoot, file));
}
