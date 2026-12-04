// Rule test: no agent machine keeps the PROD key file, so `bun run agent-access:check` fails while
// any worktree of the repository holds it or a link by its name, and the links go without a read
// of their target (docs/technical/environments.md, "Work on production"). Every value is made up.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PROD_KEY_FILE, prodKeyEntries, prodKeyOutcome, unlinkProdKeyLinks } from './prod-key-file';

/** A repository with the worktrees `one`, `two` and `gone`, whose folder was deleted without `git worktree remove`. */
function repository(root: string): { main: string; one: string; two: string } {
  const main = join(root, 'main');
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Made Up', '-c', 'user.email=made-up@example.invalid', ...args], {
      cwd: main,
      stdio: 'ignore',
    });
  mkdirSync(main);
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'made up');
  for (const name of ['one', 'two', 'gone']) git('worktree', 'add', '-q', '--detach', join(root, name));
  rmSync(join(root, 'gone'), { recursive: true, force: true });
  return { main, one: join(root, 'one'), two: join(root, 'two') };
}

test('the machine check passes only while no worktree holds the PROD key file or a link by its name', () => {
  const root = mkdtempSync(join(tmpdir(), 'prod-key-'));
  try {
    const { main, one, two } = repository(root);
    // No file and no link anywhere, and a worktree whose folder is gone holds none.
    expect(prodKeyEntries(two)).toEqual({ links: [], files: [] });
    expect(prodKeyOutcome(prodKeyEntries(two))).toEqual({ verdict: 'ok' });

    // The owner's file in the main checkout, and a dangling link in a worktree, as older setups made.
    writeFileSync(join(main, PROD_KEY_FILE), 'MADE_UP=1\n', { mode: 0o600 });
    symlinkSync(join(root, 'nowhere', PROD_KEY_FILE), join(one, PROD_KEY_FILE));
    const entries = prodKeyEntries(two);
    expect(entries).toEqual({ links: [join(one, PROD_KEY_FILE)], files: [join(main, PROD_KEY_FILE)] });
    const outcome = prodKeyOutcome(entries);
    const reason = outcome.verdict === 'failed' ? outcome.reason : '';
    expect(reason).toContain('1 link(s)');
    expect(reason).toContain('bun run prod-key:unlink');
    expect(reason).toContain(`PROD keys at ${join(main, PROD_KEY_FILE)};`);

    // The links go; the file stays for the owner, and the check still fails on it.
    expect(unlinkProdKeyLinks('links' in entries ? entries.links : [])).toEqual([join(one, PROD_KEY_FILE)]);
    expect(prodKeyEntries(two)).toEqual({ links: [], files: [join(main, PROD_KEY_FILE)] });
    rmSync(join(main, PROD_KEY_FILE));
    expect(prodKeyOutcome(prodKeyEntries(two))).toEqual({ verdict: 'ok' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('removing a link never reads its target, and a path that is no longer a link stays', () => {
  const root = mkdtempSync(join(tmpdir(), 'prod-key-unlink-'));
  const vault = join(root, 'vault');
  try {
    // A target no process of this user can open: a read would throw, lstat and unlink do not.
    mkdirSync(vault);
    writeFileSync(join(vault, 'keys'), 'MADE_UP=1\n');
    chmodSync(vault, 0o000);
    const link = join(root, PROD_KEY_FILE);
    symlinkSync(join(vault, 'keys'), link);
    const file = join(root, 'file', PROD_KEY_FILE);
    mkdirSync(join(root, 'file'));
    writeFileSync(file, 'MADE_UP=1\n');

    expect(unlinkProdKeyLinks([link, file, join(root, 'missing')])).toEqual([link]);
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();
    expect(existsSync(file)).toBe(true);
    chmodSync(vault, 0o700);
    expect(readFileSync(join(vault, 'keys'), 'utf8')).toBe('MADE_UP=1\n');
  } finally {
    chmodSync(vault, 0o700);
    rmSync(root, { recursive: true, force: true });
  }
});

test('a scan that cannot tell fails the check instead of passing it', () => {
  const root = mkdtempSync(join(tmpdir(), 'prod-key-untold-'));
  try {
    // No repository: git cannot list worktrees.
    const outside = prodKeyEntries(root);
    expect(outside).toEqual({ failed: `git could not list the worktrees of ${root}` });
    expect(prodKeyOutcome(outside)).toEqual({
      verdict: 'failed',
      reason: `git could not list the worktrees of ${root}, so it cannot rule out PROD keys`,
    });
    // A worktree lstat cannot reach.
    const { two, one } = repository(root);
    chmodSync(one, 0o000);
    try {
      expect(prodKeyEntries(two)).toEqual({
        failed: `lstat could not tell whether ${join(one, PROD_KEY_FILE)} exists`,
      });
    } finally {
      chmodSync(one, 0o700);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('setup-worktree links no PROD key file into a new worktree', () => {
  const setup = readFileSync(join(import.meta.dir, '../../scripts/setup-worktree.ts'), 'utf8');
  expect(setup).not.toContain(PROD_KEY_FILE);
  expect(setup).toContain('unlinkProdKeyLinks(entries.links)');
});
