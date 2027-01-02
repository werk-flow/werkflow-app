import { lstatSync, mkdtempSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { workspacePorts } from '../runner/app-port';

/**
 * Makes an empty folder `<prefix>-<random>-<n>` for the worktree of a further part of a split Boat plan
 * (docs/technical/boat-budget.md). The machine derives the app port from the worktree's path and
 * refuses a `.env.local` that names another, and a proof counts only under the PR checkout's
 * `.env.local`. So one folder takes name after name until its path gives the PR checkout's port.
 */
export function makePartFolder(checkout: string, prefix: string): string {
  if (!lstatSync(join(checkout, '.git')).isFile())
    throw new Error('Refused: run this in a linked worktree. No other path gives the main checkout’s port.');
  const wanted = workspacePorts(checkout).app;
  // The random part keeps two calls at once from trying the same names.
  const own = mkdtempSync(`${prefix}-`);
  let folder = own;
  // workspacePorts knows a linked worktree by its .git file.
  writeFileSync(join(folder, '.git'), '');
  for (let number = 1; workspacePorts(folder).app !== wanted; number++) {
    const next = `${own}-${number}`;
    renameSync(folder, next);
    folder = next;
  }
  unlinkSync(join(folder, '.git'));
  return realpathSync(folder);
}
