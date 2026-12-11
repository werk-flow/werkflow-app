// Rule test: a kept Boat machine is wiped by origin/main's wipe script as it is now, never by the copy
// of a branch behind main, and a script that cannot be read is refused with git's reason. Prevents a
// stale branch from failing every wipe and so starting a machine on every run
// (werk-flow/werkflow-planning#414).
// check:changed scans scripts/boat/wipe-machine.sh
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { mainWipeScript } from './main-wipe-script';
import { temporaryDirectory } from '../temporary-directory';

const SCRIPT = 'scripts/boat/wipe-machine.sh';
const scriptPath = join(import.meta.dir, '../../..', SCRIPT);

test('the wipe saves its failure reason outside the command logs and still exits 1', () => {
  const pristine = join(temporaryDirectory('boat-pristine-'), 'pristine');
  const script = readFileSync(scriptPath, 'utf8')
    .replace('/var/lib/werkflow-pristine', pristine)
    .replaceAll('sudo ', '');
  const result = spawnSync('bash', ['-c', script, 'bash', 'wipe', '/unused-checkout', 'linked'], {
    encoding: 'utf8',
  });
  const diagnostic = '[boat] wipe failed: the machine has no record of its fresh state\n';
  expect(result.status).toBe(1);
  expect(result.stderr).toBe(diagnostic);
  expect(readFileSync(join(pristine, 'wipe-failure'), 'utf8')).toBe(diagnostic);
});

test.each([
  ['chromium_headless_shell-1234/DEPENDENCIES_VALIDATED', true, ''],
  ['firefox-5678/DEPENDENCIES_VALIDATED', true, ''],
  ['webkit_ubuntu20.04_x64_special-2092/DEPENDENCIES_VALIDATED', true, ''],
  ['chromium_headless_shell-1234/DEPENDENCIES_VALIDATED', false, 'run data'],
  ['firefox-5678/firefox', false, ''],
  ['.links/DEPENDENCIES_VALIDATED', false, ''],
  ['scratch-1234/DEPENDENCIES_VALIDATED', false, ''],
  ['firefox-5678-old/DEPENDENCIES_VALIDATED', false, ''],
  ['firefox-5678/browser/DEPENDENCIES_VALIDATED', false, ''],
  ['firefox-5678/DEPENDENCIES_VALIDATED/browser', false, ''],
] as const)('the wipe classifies changed browser cache path %s', (path, spared, contents) => {
  const root = temporaryDirectory('boat-wipe-home-');
  const home = join(root, 'home');
  const file = join(home, '.local/share/ms-playwright', path);
  const recordedAt = join(root, 'marker');
  const changed = join(root, 'changed');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
  writeFileSync(recordedAt, '');
  utimesSync(recordedAt, 100, 100);
  utimesSync(file, 200, 200);

  // Load the real functions without dispatching a host-level record or wipe.
  const source = readFileSync(scriptPath, 'utf8');
  const dispatch = source.lastIndexOf('\ncase "${1:-}" in');
  expect(dispatch).toBeGreaterThan(0);
  const script = `${source.slice(0, dispatch)}
sudo() { "$@"; }
marker="$1"
changed_into "$HOME" "$2"`;
  const result = spawnSync('bash', ['-c', script, 'bash', recordedAt, changed], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home },
  });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(readFileSync(changed, 'utf8')).toBe(spared ? '' : `${file}\0`);
});

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
    cwd,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
}

function commitScript(clone: string, text: string): void {
  mkdirSync(dirname(join(clone, SCRIPT)), { recursive: true });
  writeFileSync(join(clone, SCRIPT), text);
  git(clone, 'add', SCRIPT);
  git(clone, 'commit', '-qm', text);
}

/** A remote whose main holds the wipe script, and a checkout on a branch cut from it. */
function checkoutBehindMain() {
  const root = temporaryDirectory('boat-main-wipe-');
  const origin = join(root, 'origin.git');
  const checkout = join(root, 'checkout');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, checkout);
  commitScript(checkout, 'old wipe\n');
  git(checkout, 'push', '-q', 'origin', 'main');
  git(checkout, 'switch', '-qc', 'feature');
  return { root, origin, checkout };
}

test("the wipe is main's script as fetched now, not the branch's or the last fetched main's", () => {
  const { root, origin, checkout } = checkoutBehindMain();
  // Main moves on in another clone; the checkout neither merged it nor fetched it.
  const other = join(root, 'other');
  git(root, 'clone', '-q', origin, other);
  commitScript(other, 'new wipe\n');
  git(other, 'push', '-q', 'origin', 'main');
  expect(mainWipeScript(checkout)).toBe('new wipe\n');
});

test('a checkout whose fetch refspec omits main still reads the fetched main', () => {
  const { root, origin, checkout } = checkoutBehindMain();
  // A single-branch clone: its fetch maps only feature, so a bare `fetch origin main` leaves origin/main stale.
  git(checkout, 'config', 'remote.origin.fetch', '+refs/heads/feature:refs/remotes/origin/feature');
  const other = join(root, 'other');
  git(root, 'clone', '-q', origin, other);
  commitScript(other, 'newer wipe\n');
  git(other, 'push', '-q', 'origin', 'main');
  expect(mainWipeScript(checkout)).toBe('newer wipe\n');
});

test("a wipe script that cannot be fetched or read is refused with git's reason", () => {
  const { root, checkout } = checkoutBehindMain();
  git(checkout, 'remote', 'set-url', 'origin', join(root, 'gone.git'));
  expect(() => mainWipeScript(checkout)).toThrow(/^origin\/main's wipe script cannot be read: fatal: /);
  // Main without the script: the read fails, not the fetch.
  const bare = temporaryDirectory('boat-main-wipe-');
  git(bare, 'init', '-q', '--bare', '-b', 'main', join(bare, 'origin.git'));
  git(bare, 'clone', '-q', join(bare, 'origin.git'), join(bare, 'checkout'));
  writeFileSync(join(bare, 'checkout', 'README'), 'no script');
  git(join(bare, 'checkout'), 'add', 'README');
  git(join(bare, 'checkout'), 'commit', '-qm', 'readme');
  git(join(bare, 'checkout'), 'push', '-q', 'origin', 'main');
  expect(() => mainWipeScript(join(bare, 'checkout'))).toThrow(
    /^origin\/main's wipe script cannot be read: fatal: path 'scripts\/boat\/wipe-machine\.sh' does not exist/,
  );
});
