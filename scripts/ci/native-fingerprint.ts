// The fingerprint job of .github/workflows/native-fingerprint.yml: compares the phone app's native
// fingerprint of a pull request with its base's, on the OS that builds the platform
// (docs/technical/architecture.md, "Native changes"). It runs the pull request's code, so its job
// holds a read-only token. The checkout is GitHub's merge commit, whose first parent is the base.
// Usage: bun scripts/ci/native-fingerprint.ts <android|ios>
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { changedSources, fingerprintProblems, parseFingerprint } from '../../lib/mobile/fingerprint-diff';
import { type Platform, PLATFORMS } from '../../lib/mobile/native-change';

/** The apps a store carries. A development build loads its JavaScript from Metro. */
const VARIANTS = ['staging', 'production'] as const;
const checkout = resolve(import.meta.dir, '../..');

function sh(command: string, args: readonly string[], cwd: string): void {
  const ran = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (ran.status !== 0)
    throw new Error(
      `${command} ${args.join(' ')} ended with ${ran.error?.message ?? ran.signal ?? ran.status}.`,
    );
}

/** The fingerprint of one app in an installed tree, by that tree's own `@expo/fingerprint`. */
async function fingerprintOf(tree: string, platform: Platform, variant: string, configured: boolean) {
  const child = Bun.spawn(
    [join(tree, 'node_modules/.bin/fingerprint'), 'fingerprint:generate', '--platform', platform],
    { cwd: join(tree, 'apps/mobile'), env: { ...process.env, APP_VARIANT: variant }, stderr: 'inherit' },
  );
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (code !== 0) throw new Error(`fingerprint:generate ended with ${code} in ${tree}.`);
  const fingerprint = parseFingerprint(output);
  const problems = fingerprintProblems(fingerprint, platform, configured);
  if (problems.length > 0)
    throw new Error(`The ${variant} fingerprint in ${tree} is no proof:\n${problems.join('\n')}`);
  return fingerprint;
}

const platform = PLATFORMS.find((name) => name === process.argv[2]);
if (!platform) throw new Error('Usage: bun scripts/ci/native-fingerprint.ts <android|ios>');

const base = join(mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'fingerprint-')), 'base');
sh('git', ['worktree', 'add', '--detach', base, 'HEAD^1'], checkout);
const summary = [`## Native fingerprint: ${platform}`, ''];
let changed = false;
try {
  // The base's own packages: a changed dependency is a native change.
  sh(process.execPath, ['install', '--frozen-lockfile'], base);
  for (const variant of VARIANTS) {
    const [before, after] = await Promise.all([
      fingerprintOf(base, platform, variant, false),
      fingerprintOf(checkout, platform, variant, true),
    ]);
    if (before.hash === after.hash) {
      summary.push(`- **${variant}**: unchanged (\`${after.hash}\`)`);
      continue;
    }
    changed = true;
    summary.push(`- **${variant}**: \`${before.hash}\` to \`${after.hash}\``);
    summary.push(...changedSources(before, after).map((name) => `  - \`${name}\``));
  }
} finally {
  sh('git', ['worktree', 'remove', '--force', base], checkout);
}
console.info(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${platform}=${changed}\n`);
