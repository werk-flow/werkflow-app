// Rule test: no agent machine keeps the PROD key file, so `bun run agent-access:check` fails while
// any worktree of the repository holds it or a link by its name, and the links go without a read
// of their target (docs/technical/environments.md, "Work on production"). Every value is made up.
// check:changed scans scripts/setup-worktree.ts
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

import {
  PROD_KEY_FILE,
  namesProdKeyFile,
  prodKeyEntries,
  prodKeyOutcome,
  unlinkProdKeyLinks,
} from './prod-key-file';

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
    expect(prodKeyEntries(two)).toEqual({ links: [], files: [], untold: [] });
    expect(prodKeyOutcome(prodKeyEntries(two))).toEqual({ verdict: 'ok' });

    // The owner's file in the main checkout, and a dangling link in a worktree, as older setups made.
    writeFileSync(join(main, PROD_KEY_FILE), 'MADE_UP=1\n', { mode: 0o600 });
    symlinkSync(join(root, 'nowhere', PROD_KEY_FILE), join(one, PROD_KEY_FILE));
    const entries = prodKeyEntries(two);
    expect(entries).toEqual({
      links: [join(one, PROD_KEY_FILE)],
      files: [join(main, PROD_KEY_FILE)],
      untold: [],
    });
    const outcome = prodKeyOutcome(entries);
    const reason = outcome.verdict === 'failed' ? outcome.reason : '';
    expect(reason).toContain('1 link(s)');
    expect(reason).toContain('bun run prod-key:unlink');
    expect(reason).toContain(`PROD keys at ${join(main, PROD_KEY_FILE)};`);

    // A link under another case of the name counts too: a case-insensitive volume resolves it to the file.
    const upper = join(two, PROD_KEY_FILE.toUpperCase());
    symlinkSync(join(root, 'nowhere'), upper);
    const withUpper = prodKeyEntries(two);
    expect('links' in withUpper ? withUpper.links.toSorted() : []).toEqual(
      [join(one, PROD_KEY_FILE), upper].toSorted(),
    );
    expect(unlinkProdKeyLinks([upper]).removed).toEqual([upper]);

    // The links go; the file stays for the owner, and the check still fails on it.
    expect(unlinkProdKeyLinks('links' in entries ? entries.links : [])).toEqual({
      removed: [join(one, PROD_KEY_FILE)],
      failed: [],
    });
    expect(prodKeyEntries(two)).toEqual({ links: [], files: [join(main, PROD_KEY_FILE)], untold: [] });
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

    // A link in a folder that refuses the unlink is answered, and the links after it still go.
    const locked = join(root, 'locked');
    mkdirSync(locked);
    symlinkSync(join(root, 'nowhere'), join(locked, PROD_KEY_FILE));
    chmodSync(locked, 0o500);
    const later = join(root, 'later', PROD_KEY_FILE);
    mkdirSync(join(root, 'later'));
    symlinkSync(join(root, 'nowhere'), later);

    expect(
      unlinkProdKeyLinks([link, file, join(root, 'missing'), join(locked, PROD_KEY_FILE), later]),
    ).toEqual({
      removed: [link, later],
      failed: [join(locked, PROD_KEY_FILE)],
    });
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();
    expect(existsSync(file)).toBe(true);
    chmodSync(vault, 0o700);
    expect(readFileSync(join(vault, 'keys'), 'utf8')).toBe('MADE_UP=1\n');
  } finally {
    chmodSync(vault, 0o700);
    if (existsSync(join(root, 'locked'))) chmodSync(join(root, 'locked'), 0o700);
    rmSync(root, { recursive: true, force: true });
  }
});

test('a scan that cannot tell fails the check instead of passing it', () => {
  const root = mkdtempSync(join(tmpdir(), 'prod-key-untold-'));
  try {
    // No repository: git cannot list worktrees.
    const outside = prodKeyEntries(root);
    const untold = `git could not list the worktrees of ${root} as UTF-8 paths`;
    expect(outside).toEqual({ failed: untold });
    expect(prodKeyOutcome(outside)).toEqual({
      verdict: 'failed',
      reason: `${untold}, so it cannot rule out PROD keys`,
    });
    // A worktree lstat cannot reach fails the check, and the links found in the others still go.
    const { main, two, one } = repository(root);
    symlinkSync(join(root, 'nowhere'), join(two, PROD_KEY_FILE));
    chmodSync(one, 0o000);
    try {
      const entries = prodKeyEntries(main);
      expect(entries).toEqual({
        links: [join(two, PROD_KEY_FILE)],
        files: [],
        untold: [join(one, PROD_KEY_FILE)],
      });
      expect(unlinkProdKeyLinks('links' in entries ? entries.links : []).removed).toEqual([
        join(two, PROD_KEY_FILE),
      ]);
      expect(prodKeyOutcome(prodKeyEntries(main))).toEqual({
        verdict: 'failed',
        reason: `lstat could not tell whether ${join(one, PROD_KEY_FILE)} exist(s)`,
      });
    } finally {
      chmodSync(one, 0o700);
    }
    // A registered worktree whose path is no UTF-8 would decode to another path. Its registration is
    // rewritten in place, so no file system has to hold a name that is no UTF-8.
    writeFileSync(
      join(main, '.git/worktrees/gone/gitdir'),
      Buffer.concat([Buffer.from(join(root, 'bad')), Buffer.from([0xff]), Buffer.from('/.git\n')]),
    );
    expect(prodKeyEntries(two)).toEqual({
      failed: `git could not list the worktrees of ${two} as UTF-8 paths`,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('setup-worktree links no PROD key file into a new worktree', () => {
  const setup = readFileSync(join(import.meta.dir, '../../scripts/setup-worktree.ts'), 'utf8');
  // Neither the file's name nor its constant: setup links only the local and DEV backups.
  expect(setup).not.toContain(PROD_KEY_FILE);
  expect(setup).not.toContain('PROD_KEY_FILE');
  expect(setup).toContain('unlinkProdKeyLinks(');
});

test('the access check skips the PROD key file in every case a case-insensitive volume resolves', () => {
  for (const name of [PROD_KEY_FILE, PROD_KEY_FILE.toUpperCase(), `.Env${PROD_KEY_FILE.slice(4)}`])
    expect(namesProdKeyFile(name), name).toBe(true);
  for (const name of ['.env.local', '.env.dev-backup', `${PROD_KEY_FILE}.old`])
    expect(namesProdKeyFile(name), name).toBe(false);
});
