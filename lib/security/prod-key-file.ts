import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import type { Outcome } from './staging-agent-keys';

// No agent machine keeps the PROD key file: it lives in the owner's password
// manager and enters a checkout only for the owner's production session
// (docs/technical/environments.md, "Work on production"). This module finds the
// file, or a link by its name, in every worktree of the repository, and removes
// the links. It lists each worktree's folder, looks at an entry with lstat alone
// and unlinks only links, so it never opens the file or follows a link to its target. Only Node built-ins: setup-worktree
// imports it before the install.

/** The file that holds PROD keys for the owner's production session (`bun run env:prod`). */
export const PROD_KEY_FILE = '.env.live-backup';

/** Whether a folder entry may be the PROD key file: a case-insensitive volume, as macOS uses, resolves any case of it. */
export function namesProdKeyFile(name: string): boolean {
  return name.toLowerCase() === PROD_KEY_FILE;
}

/**
 * The links and the other entries by the PROD key file's name, and the paths lstat could not check;
 * `failed` when git cannot list the worktrees.
 */
export type ProdKeyEntries = { links: string[]; files: string[]; untold: string[] } | { failed: string };

/**
 * Each worktree git lists for the repository of `checkout`, the main checkout first. A path that is
 * no valid UTF-8 would decode to another path, which lstat would check instead, so it throws.
 */
function repositoryWorktrees(checkout: string): string[] {
  const porcelain = new TextDecoder('utf-8', { fatal: true }).decode(
    execFileSync('git', ['worktree', 'list', '--porcelain', '-z'], {
      cwd: checkout,
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  );
  return porcelain
    .split('\0')
    .filter((field) => field.startsWith('worktree '))
    .map((field) => field.slice('worktree '.length));
}

/** A worktree whose folder is gone or is no folder holds nothing; any other error leaves the scan unable to tell. */
const ABSENT = new Set(['ENOENT', 'ENOTDIR']);

/**
 * Every entry in the worktrees of `checkout`'s repository that `namesProdKeyFile` matches, in any
 * case. A link counts whether or not its target exists: a dangling one comes alive when the file
 * returns. When git cannot list the worktrees the scan fails; a worktree or entry the scan cannot
 * read is `untold`, and the others are still scanned.
 */
export function prodKeyEntries(checkout: string): ProdKeyEntries {
  let worktrees: string[];
  try {
    worktrees = repositoryWorktrees(checkout);
  } catch {
    return { failed: `git could not list the worktrees of ${checkout} as UTF-8 paths` };
  }
  if (worktrees.length === 0) return { failed: `git listed no worktree for ${checkout}` };
  const links: string[] = [];
  const files: string[] = [];
  const untold: string[] = [];
  const absent = (error: unknown) =>
    error instanceof Error && 'code' in error && ABSENT.has(String(error.code));
  for (const worktree of worktrees) {
    let names: string[];
    try {
      names = readdirSync(worktree).filter(namesProdKeyFile);
    } catch (error) {
      if (!absent(error)) untold.push(join(worktree, PROD_KEY_FILE));
      continue;
    }
    for (const path of names.map((name) => join(worktree, name)))
      try {
        const entry = lstatSync(path, { throwIfNoEntry: false });
        if (entry) (entry.isSymbolicLink() ? links : files).push(path);
      } catch (error) {
        if (!absent(error)) untold.push(path);
      }
  }
  return { links, files, untold };
}

/** The machine check's verdict: no file and no link by the PROD key file's name, and what to do otherwise. */
export function prodKeyOutcome(entries: ProdKeyEntries): Outcome {
  if ('failed' in entries)
    return { verdict: 'failed', reason: `${entries.failed}, so it cannot rule out PROD keys` };
  const { links, files, untold } = entries;
  if (links.length === 0 && files.length === 0 && untold.length === 0) return { verdict: 'ok' };
  const reasons = [];
  if (untold.length) reasons.push(`lstat could not tell whether ${untold.join(', ')} exist(s)`);
  if (links.length)
    reasons.push(
      `${links.length} link(s) by its name; \`bun run prod-key:unlink\` removes them without reading them`,
    );
  if (files.length)
    reasons.push(
      `PROD keys at ${files.join(', ')}; the owner deletes the file after the production session ` +
        '(docs/technical/environments.md, "Work on production")',
    );
  return { verdict: 'failed', reason: reasons.join('. ') };
}

/**
 * Removes each path that is still a link. Unlinking removes the link, never its target, and a
 * path that became anything else since the scan stays. A link gone meanwhile counts as neither;
 * any other failure is answered and the remaining links are still removed.
 */
export function unlinkProdKeyLinks(links: readonly string[]): { removed: string[]; failed: string[] } {
  const removed: string[] = [];
  const failed: string[] = [];
  for (const path of links)
    try {
      if (!lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) continue;
      unlinkSync(path);
      removed.push(path);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) failed.push(path);
    }
  return { removed, failed };
}
