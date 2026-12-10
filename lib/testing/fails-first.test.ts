// Rule test: a regression test that passes on the base's source is reported as not proving its fix,
// and one that fails there as proof. The fixture is the shape of a kept finding in
// werk-flow/werkflow-app#580: a retry gained a rate limit on its stored recipient, but the test's
// limiter stand-in refused every key, so the test passed with or without the new check.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { failsFirstExitCode, formatFailsFirst, readVerdict, runFailsFirst } from './fails-first';
import { temporaryDirectory } from './temporary-directory';

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
}

function commit(repository: string, files: Record<string, string>): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), text);
  }
  git(repository, 'add', '-A');
  git(repository, 'commit', '-qm', 'change');
  return git(repository, 'rev-parse', 'HEAD');
}

const RETRY_BEFORE = `export const retry = (allowed: (key: string) => boolean, organization: string, recipient: string) =>
  allowed(organization) ? 'sent' : 'rate_limited';
`;
const RETRY_FIXED = `export const retry = (allowed: (key: string) => boolean, organization: string, recipient: string) =>
  allowed(organization) && allowed(recipient) ? 'sent' : 'rate_limited';
`;
const WEAK_TEST = `import { expect, test } from 'bun:test';
import { retry } from './retry';
test('a retry counts its stored recipient', () => {
  expect(retry(() => false, 'org', 'a@example.test')).toBe('rate_limited');
});
`;
const STRONG_TEST = `import { expect, test } from 'bun:test';
import { retry } from './retry';
test('a retry counts its stored recipient', () => {
  expect(retry((key) => key === 'org', 'org', 'a@example.test')).toBe('rate_limited');
});
`;

test('a test that passes without the fix is named; one that fails without it proves the fix', () => {
  const repository = temporaryDirectory('fails-first-repo-');
  git(repository, 'init', '-q');
  const base = commit(repository, { 'lib/retry.ts': RETRY_BEFORE });
  const head = commit(repository, {
    'lib/retry.ts': RETRY_FIXED,
    'lib/retry-weak.test.ts': WEAK_TEST,
    'lib/retry-strong.test.ts': STRONG_TEST,
  });

  const result = runFailsFirst({
    repositoryRoot: repository,
    base,
    head,
    tests: [],
    checkoutParent: temporaryDirectory('fails-first-checkouts-'),
    testCommand: ['bun', 'test'],
  });

  expect(result).toMatchObject({
    kind: 'checked',
    revertedSourceFiles: 1,
    files: [
      {
        path: 'lib/retry-strong.test.ts',
        verdict: { kind: 'fails', firstFailure: 'a retry counts its stored recipient' },
      },
      { path: 'lib/retry-weak.test.ts', verdict: { kind: 'passes' } },
    ],
  });
  expect(failsFirstExitCode(result)).toBe(1);
  expect(formatFailsFirst(result)).toContain('| `lib/retry-weak.test.ts` | **passes**');
  expect(git(repository, 'worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
});

test('a PR without a source change or a unit test is not checked, never passed', () => {
  const repository = temporaryDirectory('fails-first-repo-');
  git(repository, 'init', '-q');
  const base = commit(repository, { 'lib/retry.ts': RETRY_BEFORE });
  const head = commit(repository, { 'lib/retry-weak.test.ts': WEAK_TEST });
  const result = runFailsFirst({
    repositoryRoot: repository,
    base,
    head,
    tests: [],
    checkoutParent: temporaryDirectory('fails-first-checkouts-'),
    testCommand: ['bun', 'test'],
  });
  expect(result.kind).toBe('nothing-to-check');
  expect(failsFirstExitCode(result)).toBe(2);
});

test('only a complete summary with a named failure is proof; a file that does not load is not', () => {
  expect(readVerdict('[unit-watchdog] Stopped: the unit run passed its deadline').kind).toBe('unknown');
  expect(readVerdict(' 0 pass\n 0 fail\nRan 0 tests across 1 file.').kind).toBe('unknown');
  expect(readVerdict('(fail) a case\n 1 fail\n').kind).toBe('unknown');
  expect(readVerdict('(fail) a case\n 1 fail\nRan 1 test across').kind).toBe('unknown');
  expect(readVerdict('(fail) a case\n 0 pass\n 1 fail\nRan 1 test across 1 file. [').kind).toBe('unknown');
  expect(
    readVerdict(
      'error: Module not found "./lib/testing/fixtures/gone.ts"\n(fail) a boundary [5.00ms]\n 0 pass\n 1 fail\nRan 1 test across 1 file. [9.00ms]',
    ).kind,
  ).toBe('unloadable');
  expect(
    readVerdict(
      "error: Cannot find module '@/lib/x' from 'lib/testing/fixtures/x.ts'\n(fail) a boundary [5.00ms]\n 0 pass\n 1 fail\nRan 1 test across 1 file. [9.00ms]",
    ).kind,
  ).toBe('unloadable');
  expect(
    readVerdict('(fail) a case\n 0 pass\n\u001b[31m 1 fail\u001b[0m\nRan 1 test across 1 file. [9.00ms]'),
  ).toEqual({
    kind: 'fails',
    firstFailure: 'a case',
  });
  expect(
    readVerdict(
      "error: Cannot find module './retry' from 'lib/retry.test.ts'\n 0 pass\n 1 fail\n 1 error\nRan 1 test across 1 file. [9.00ms]",
    ).kind,
  ).toBe('unloadable');
});
