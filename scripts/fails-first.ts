import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { failsFirstExitCode, formatFailsFirst, runFailsFirst } from '../lib/testing/fails-first';

// `bun run test:fails-first [--base <rev>] [--head <rev>] [-- <test file>...]`: proves that a PR's regression tests
// fail without its fix (lib/testing/fails-first.ts). Run it for a PR that names a fixed defect and
// paste its output into the PR body. The base defaults to the merge base with origin/main.
const repositoryRoot = resolve(import.meta.dir, '..');
const gitOutput = (args: string[]): string => {
  const run = spawnSync('git', args, { cwd: repositoryRoot, encoding: 'utf8' });
  if (run.status !== 0) {
    console.error(`git ${args.join(' ')} failed: ${run.stderr.trim()}`);
    process.exit(2);
  }
  return run.stdout.trim();
};

const usage = 'Usage: bun run test:fails-first [--base <rev>] [--head <rev>] [-- <test file>...]';
const flags = new Map<string, string>();
const tests: string[] = [];
const given = process.argv.slice(2).filter((argument) => argument !== '--');
for (let index = 0; index < given.length; index += 1) {
  const argument = given[index] ?? '';
  if (argument !== '--base' && argument !== '--head') {
    tests.push(argument);
    continue;
  }
  const value = given[index + 1];
  if (value === undefined) {
    console.error(usage);
    process.exit(2);
  }
  flags.set(argument, value);
  index += 1;
}
const head = flags.get('--head') ?? 'HEAD';
if (head === 'HEAD' && gitOutput(['status', '--porcelain', '--untracked-files=no']))
  console.error('[fails-first] Uncommitted changes are not checked; the check reads the committed HEAD.');

const result = runFailsFirst({
  repositoryRoot,
  base: flags.get('--base') ?? gitOutput(['merge-base', head, 'origin/main']),
  head,
  tests,
  // Inside the git directory: on disk, outside every tool's scan, never the agent machine's RAM /tmp.
  checkoutParent: join(
    resolve(repositoryRoot, gitOutput(['rev-parse', '--git-common-dir'])),
    'werkflow-fails-first',
  ),
  testCommand: ['bun', 'scripts/run-unit-tests.ts'],
});
console.log(formatFailsFirst(result));
process.exitCode = failsFirstExitCode(result);
