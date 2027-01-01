// Rule test: a whole-repository tsc, a type-aware eslint and `next build` run only through a
// command that waits for a heavy slot or room (lib/testing/runner/heavy-slot.ts) or on Boat; a direct run is refused
// with the sanctioned command.
// check:changed scans lib/testing/**
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { z } from 'zod';
import {
  BROAD_LINT_FILES,
  heavyCommandRefusal,
  lintedFileCount,
  lintLanes,
  lintRuns,
  typeChecksRepository,
  WHOLE_LINT_PARTS,
} from './heavy-command';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const refusal = (command: string) => heavyCommandRefusal(command, repositoryRoot);

test('a whole-repository type check is refused through every launcher, prefix and chain', () => {
  const passed = [
    'tsc --noEmit',
    'tsc --noEmit -p tsconfig.json',
    `tsc --project=${repositoryRoot}`,
    'tsgo --noEmit',
    // In build mode `-v` means verbose, and every operand is a project.
    'tsc -b -v --force',
    'tsc -b apps/mobile .',
    'tsc -b --generateTrace /tmp/trace --force',
    'bunx tsc --noEmit',
    'bun x tsc --noEmit',
    'bun run tsc --noEmit',
    'pnpm exec tsc --noEmit',
    'env NODE_OPTIONS=--max-old-space-size=8192 npx tsc -p .',
    'nice -n 10 tsc --noEmit',
    'node node_modules/typescript7/bin/tsc --noEmit --incremental false',
    'timeout 600 bunx tsc --noEmit',
    'git status && tsc --noEmit',
    // TypeScript finds the root tsconfig.json from a subfolder.
    'cd lib/testing && tsc --noEmit',
    // A subshell's cd does not reach the commands after it.
    '(cd /home && pwd); tsc --noEmit',
    'bash -lc "tsc --noEmit"',
  ].filter((command) => !refusal(command)?.includes('bun run typecheck'));
  expect(passed).toEqual([]);
});

test('a direct type-aware lint is refused in a checkout, whether it names the repository or one file', () => {
  const passed = [
    'eslint .',
    'bunx eslint .',
    'node node_modules/eslint/bin/eslint.js .',
    'cd components && eslint .',
    // The targeted lints agents ran most often (werk-flow/werkflow-planning#94). They cannot wait for room.
    'eslint lib/testing/runner/heavy-slot.ts',
    'git diff --name-only -z | xargs -0 bunx eslint',
    'git diff --name-only | xargs --max-args 20 bunx eslint',
    'git diff --name-only -z | xargs -0n 20 bunx eslint',
    "git diff --name-only | xargs -n 20 -I {} sh -c 'bunx eslint {}'",
  ].filter((command) => !refusal(command)?.includes('bun run test:verify --group static:lint'));
  expect(passed).toEqual([]);
  // A folder counts all its files, so `bun run lint lib/testing` takes the slot of a broad lint.
  expect(lintedFileCount(['lib/testing'], repositoryRoot)).toBeGreaterThan(BROAD_LINT_FILES);
});

test('a direct Next build is refused, with the recorded build in its place', () => {
  const passed = ['bunx next build', 'node node_modules/next/dist/bin/next build'].filter(
    (command) => !refusal(command)?.includes('bun run test:server'),
  );
  expect(passed).toEqual([]);
});

test('the hook refuses with exit 2 and the reason, and passes a sanctioned call', () => {
  const run = (command: string) =>
    spawnSync(process.execPath, [resolve(repositoryRoot, '.claude/hooks/refuse-heavy-commands.ts')], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repositoryRoot }),
      encoding: 'utf8',
    });
  const refused = run('bunx tsc --noEmit');
  expect(refused.status).toBe(2);
  expect(refused.stderr).toContain('bun run typecheck');
  expect(run('bun run typecheck').status).toBe(0);
});

// The guard lets the package scripts through because they take a slot themselves.
test('bun run typecheck, lint, build and a broad test:unit take a heavy slot', () => {
  const scripts = z
    .object({ scripts: z.record(z.string(), z.string()) })
    .parse(JSON.parse(readFileSync(resolve(repositoryRoot, 'package.json'), 'utf8'))).scripts;
  expect(scripts.typecheck).toStartWith('bun scripts/heavy.ts -- ');
  expect(scripts.lint).toBe('bun scripts/lint.ts');
  expect(scripts.build).toBe('bun scripts/build.ts');
  expect(readFileSync(resolve(repositoryRoot, 'scripts/build.ts'), 'utf8')).toContain(
    'await acquireHeavySlot(',
  );
  expect(readFileSync(resolve(repositoryRoot, 'scripts/lint.ts'), 'utf8')).toContain('runInHeavySlot(');
  // Only for a run of many convention tests (unit-run-weight.ts).
  expect(scripts['test:unit']).toBe('bun scripts/run-unit-tests.ts');
  expect(readFileSync(resolve(repositoryRoot, 'scripts/run-unit-tests.ts'), 'utf8')).toContain(
    "if (isBroadUnitRun(selected)) (await acquireHeavySlot('test:unit'))?.enterUnitPhase();",
  );
});

test('scripts/heavy.ts knows the type check of the whole repository among its commands', () => {
  const checks = (...command: string[]): boolean => typeChecksRepository(command, repositoryRoot);
  expect(checks('node', 'node_modules/typescript7/bin/tsc', '--noEmit', '--incremental', 'false')).toBe(true);
  expect(checks('sh', '-c', 'cd lib && bunx tsc --noEmit')).toBe(true);
  expect(checks('tsc', '--version')).toBe(false);
  expect(checks('tsc', '-b', '--help')).toBe(false);
  expect(checks('tsc', '-b', 'apps/mobile', '--force', 'false')).toBe(false);
  expect(checks('tsc', '--noEmit', 'lib/utils.ts')).toBe(false);
  expect(checks('next', 'build')).toBe(false);
});

// One type-aware eslint process over the whole repository reached 3.8 GiB live of its 4 GiB heap.
test('a whole-repository lint runs in parts under a lower heap ceiling; any other lint runs once', () => {
  const whole = lintRuns(['--fix']);
  expect(whole.heapMb).toBe(3072);
  expect(whole.runs.length).toBe(WHOLE_LINT_PARTS.length);
  expect(whole.runs[0]).toEqual(['--fix', 'lib', '--ignore-pattern', 'lib/[d-z]*']);
  expect(lintRuns([]).runs.length).toBe(WHOLE_LINT_PARTS.length);
  // A formatter, an output file, a warning limit, own ignores or stdin keep eslint's one-run meaning.
  for (const args of [['components'], ['-f', 'json'], ['--max-warnings', '5'], ['--no-ignore'], ['--stdin']])
    expect([args, lintRuns(args)]).toEqual([args, { runs: [args], heapMb: 4096 }]);
});

test('a shared machine lints one part at a time', () => {
  expect(lintLanes({})).toBe(1);
});

test('every path falls into exactly one part of a whole-repository lint', async () => {
  const parts = await Promise.all(
    WHOLE_LINT_PARTS.map(async ({ paths, ignores }) => {
      const eslint = new ESLint({
        cwd: repositoryRoot,
        // No configuration file: only the part's ignore patterns decide.
        overrideConfigFile: true,
        overrideConfig: { files: ['**/*.ts'] },
        ignorePatterns: [...ignores],
      });
      return async (path: string) =>
        paths.some((root) => root === '.' || path.startsWith(`${root}/`)) &&
        !(await eslint.isPathIgnored(path));
    }),
  );
  const paths = [
    'lib/ai/model.ts',
    'lib/c-last.ts',
    'lib/d-first/index.ts',
    'lib/h-last.ts',
    'lib/i-first/index.ts',
    'lib/n-last.ts',
    'lib/o-first/index.ts',
    'lib/r-last.ts',
    'lib/s-first/index.ts',
    'lib/t-last.ts',
    'lib/u-first/index.ts',
    'lib/time-tracking/helpers.ts',
    'lib/testing/runner/heavy-command.ts',
    'lib/testing/fixtures/work.ts',
    'lib/_example.ts',
    'lib/2fa/login.ts',
    'lib/API/index.ts',
    'tests/golden/start.spec.ts',
    'tests/ui-contracts/start.spec.ts',
    'components/k-last.ts',
    'components/l-first/index.ts',
    'components/_example.ts',
    'apps/mobile/components/shared.ts',
    'components/lib/shared.ts',
    'components/tests/shared.ts',
    'packages/apps/shared.ts',
    'scripts/lint.ts',
    'proxy.ts',
  ];
  const owners = await Promise.all(
    paths.map(async (path) => [
      path,
      (await Promise.all(parts.map((inPart) => inPart(path)))).filter(Boolean).length,
    ]),
  );
  expect(owners).toEqual(paths.map((path) => [path, 1]));
});
