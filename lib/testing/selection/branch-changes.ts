import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDocumentationInput } from '../evidence/group-evidence';
import { CHANGED_CHECK_BASE } from '../runner/changed-check';

const GIT = { encoding: 'utf8' as const, maxBuffer: 16 * 1024 * 1024 };

/** HEAD's merge base with origin/main, or undefined when git cannot name one, such as without origin/main. */
function branchBase(repository: string): string | undefined {
  try {
    const base = execFileSync('git', ['merge-base', 'HEAD', CHANGED_CHECK_BASE], {
      ...GIT,
      cwd: repository,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return base || undefined;
  } catch (error) {
    // -- Without origin/main the edits since HEAD are all git can name; the warning says the selection is narrower.
    console.warn(
      `[verify] No merge base with ${CHANGED_CHECK_BASE} (${error instanceof Error ? error.message.split('\n')[0] : String(error)}); selecting from the changes since HEAD.`,
    );
    return undefined;
  }
}

/**
 * The inputs a checkout without a passed report changed: its branch's commits since the merge base
 * with origin/main, the working tree's edits and its untracked files. Boat verifies only committed
 * trees, so a clean tree is the usual case; with the edits since HEAD alone, a checkout's first
 * verify after a commit selected no browser group (werkflow-app#1180).
 */
export function branchInputChanges(repository: string, inputs: Readonly<Record<string, unknown>>): string[] {
  const options = { ...GIT, cwd: repository };
  const base = branchBase(repository) ?? 'HEAD';
  const changed = execFileSync(
    'git',
    ['-c', 'core.safecrlf=false', 'diff', '--name-only', '-z', base, '--'],
    options,
  );
  const added = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], options);
  return [...new Set([...changed.split('\0'), ...added.split('\0')])].filter(
    (file) =>
      file && !isDocumentationInput(file) && (file in inputs || !existsSync(resolve(repository, file))),
  );
}
