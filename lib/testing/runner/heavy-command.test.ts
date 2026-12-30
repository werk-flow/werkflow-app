// Rule test: a whole-repository tsc, a type-aware eslint and `next build` run only through a
// command that waits for a heavy slot or room (lib/testing/runner/heavy-slot.ts) or on Boat; a direct run is refused
// with the sanctioned command.
// check:changed scans **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}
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
  withHeavyNodeHeap,
} from './heavy-command';
import { START_COST } from './machine-room';
import { temporaryDirectory } from '../temporary-directory';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const refusal = (command: string) => heavyCommandRefusal(command, repositoryRoot);

test('a whole-repository type check is refused through every launcher, prefix and chain', () => {
  const passed = [
    'tsc --noEmit',
    'tsc',
    'tsc --noEmit -p tsconfig.json',
    'tsc --noEmit -p .',
    `tsc -p ${repositoryRoot}/tsconfig.json`,
    `tsc --project=${repositoryRoot}`,
    'tsc --build',
    // In build mode `-v` means verbose, and every operand is a project.
    'tsc -b -v --force',
    'tsc -b apps/mobile .',
    'tsc -b --generateTrace /tmp/trace --force',
    'tsc --explainFiles --noEmit',
    'tsgo --noEmit',
    'bunx tsc --noEmit',
    'bunx --bun tsc --noEmit',
    'bun x tsc --noEmit',
    'bun run tsc --noEmit',
    'npx tsc --noEmit',
    'npx -y tsc --noEmit',
    'pnpm exec tsc --noEmit',
    './node_modules/.bin/tsc --noEmit',
    `${repositoryRoot}/node_modules/.bin/tsc --noEmit`,
    'node node_modules/typescript/bin/tsc --noEmit',
    'node --max-old-space-size=8192 node_modules/typescript/bin/tsc --noEmit',
    'node node_modules/typescript7/bin/tsc --noEmit --incremental false',
    'NODE_OPTIONS=--max-old-space-size=8192 tsc --noEmit',
    'env NODE_OPTIONS=--max-old-space-size=8192 npx tsc -p .',
    'timeout 600 bunx tsc --noEmit',
    'timeout -k 10 600 tsc --noEmit',
    'nice -n 10 tsc --noEmit',
    'time tsc --noEmit',
    'git status && tsc --noEmit',
    'bun install; tsc --noEmit 2>&1 | tail -20',
    'git diff --stat || bunx tsc --noEmit > /dev/null',
    '(cd lib && cd .. && tsc --noEmit)',
    // TypeScript finds the root tsconfig.json from a subfolder.
    'cd lib/testing && tsc --noEmit',
    `cd ${repositoryRoot} && bunx tsc --noEmit`,
    // A subshell's cd does not reach the commands after it.
    '(cd /home && pwd); tsc --noEmit',
    'bash -lc "tsc --noEmit"',
    "sh -c 'bunx tsc --noEmit | head'",
    'echo "$(tsc --noEmit)"',
  ].filter((command) => !refusal(command)?.includes('bun run typecheck'));
  expect(passed).toEqual([]);
});

test('a direct type-aware lint is refused in a checkout, whether it names the repository or one file', () => {
  const passed = [
    'eslint',
    'eslint .',
    'eslint ./',
    'bunx eslint .',
    'npx eslint --max-warnings 0 lib',
    './node_modules/.bin/eslint components',
    'node node_modules/eslint/bin/eslint.js .',
    'CI=1 eslint lib tests scripts',
    'eslint --max-warnings 0 lib tests scripts playwright*.config.ts',
    'eslint --no-warn-ignored --rule {} lib tests scripts playwright*.config.ts -f unix',
    'eslint lib tests scripts playwright*.config.ts -f json -o ~/scratch/hyg.json',
    'eslint components/auftraege lib',
    'git diff --name-only && eslint . --cache',
    'bash -c "eslint ."',
    // eslint expands braces and `**`, which a git pathspec does not.
    'eslint "lib/**/*.{ts,tsx}"',
    "bunx eslint './components/**/*.tsx'",
    'cd components && eslint .',
    'cd lib && eslint "../components/**/*.tsx"',
    `eslint "${repositoryRoot}/components/**/*.tsx"`,
    // The targeted lints agents ran most often (werk-flow/werkflow-planning#94). They cannot wait for room.
    'eslint lib/testing/runner/heavy-slot.ts',
    'eslint --max-warnings 0 --no-warn-ignored components/ui/button.tsx lib/security/shell-words.ts',
    'bunx eslint lib/testing/runner',
    'cd lib/testing/runner && eslint .',
    'eslint $(git diff --name-only | grep -E "\\.(ts|tsx)$")',
    // werk-flow/werkflow-app#1473: beside a Next build on the PC.
    'bunx eslint lib/testing/drift components/auftraege/billing',
    'git diff --name-only -z | xargs -0 bunx eslint',
    'git diff --name-only | xargs --max-args 20 bunx eslint',
    'git diff --name-only -z | xargs -0n 20 bunx eslint',
    'cat lib/time.ts | bunx eslint --stdin --stdin-filename lib/time.ts',
    "git diff --name-only | xargs -n 20 -I {} sh -c 'bunx eslint {}'",
  ].filter((command) => !refusal(command)?.includes('bun run test:verify --group static:lint'));
  expect(passed).toEqual([]);
  expect(lintedFileCount(['components'], repositoryRoot)).toBeGreaterThan(BROAD_LINT_FILES);
  expect(heavyCommandRefusal('tsc --noEmit', resolve(repositoryRoot, 'lib'))).toContain('bun run typecheck');
  // A subshell's cd may reach the repository root from a small folder, and after a
  // subshell a relative cd may start from the folder before it.
  const runner = resolve(repositoryRoot, 'lib/testing/runner');
  expect(heavyCommandRefusal('(cd ../../.. && eslint .)', runner)).toContain('static:lint');
  // `bun run lint` starts in the root, where `.` is the whole repository.
  expect(heavyCommandRefusal('eslint .', runner)).toContain('from the repository root');
  expect(heavyCommandRefusal('(cd /tmp && pwd); cd ../../.. && eslint .', runner)).toContain('static:lint');
});

test('a direct Next build is refused, with the recorded build in its place', () => {
  const passed = [
    'next build',
    'bunx next build',
    'npx next build --debug',
    'bun run next build',
    'node node_modules/next/dist/bin/next build',
    'NODE_ENV=production next build',
    'rm -rf /home/x/.next && next build',
  ].filter((command) => !refusal(command)?.includes('bun run test:server'));
  expect(passed).toEqual([]);
});

test('the package scripts, check:changed, test:verify and the heavy wrapper take a slot and pass', () => {
  const refused = [
    'bun run typecheck',
    'bun run lint',
    'bun run lint components/ui/button.tsx',
    'bun run build',
    'bun run check:changed',
    'bun run test:verify --group static:typecheck,static:lint',
    'bun run test:server local',
    'npm run typecheck',
    'bun scripts/heavy.ts -- tsc --noEmit',
    'bun scripts/heavy.ts -- node node_modules/typescript/bin/tsc --explainFiles',
    'bun scripts/heavy.ts -- bash -c "eslint ."',
    'bun scripts/lint.ts lib',
  ].filter((command) => refusal(command) !== undefined);
  expect(refused).toEqual([]);
});

test('targeted type checks, information flags and mentions as data pass', () => {
  const refused = [
    'eslint --version',
    'git diff --name-only | xargs prettier --check',
    'tsc --version',
    'bunx tsc --showConfig',
    'tsc --help',
    'tsc -p ~/scratch/drift-b47/tsconfig.json',
    'tsc --noEmit lib/time.ts',
    'next dev',
    'grep -rn "tsc --noEmit" docs',
    'rg "next build" scripts',
    'echo "eslint . would be refused"',
    'git commit -m "tsc --noEmit is refused"',
    "cat > note.md <<'EOF'\ntsc --noEmit\nnext build\nEOF",
  ].filter((command) => refusal(command) !== undefined);
  expect(refused).toEqual([]);
});

test('outside a WerkFlow checkout a plain tsc and eslint pass', () => {
  const folder = temporaryDirectory('werkflow-heavy-command-');
  expect(heavyCommandRefusal('tsc --noEmit', folder)).toBeUndefined();
  expect(heavyCommandRefusal('eslint .', folder)).toBeUndefined();
  expect(refusal(`cd ${folder} && tsc --noEmit`)).toBeUndefined();
  expect(refusal(`bash -c "cd ${folder} && tsc --noEmit"`)).toBeUndefined();
  // Inside a nested shell, its cd stays there.
  expect(refusal(`bash -c "cd ${folder}" && tsc --noEmit`)).toContain('bun run typecheck');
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

// Node's default heap follows the machine's memory: a 6 GiB runner ran out of memory linting a tree
// a 16 GB runner passed. Lint and build set the heap themselves, so no runner has to.
test('lint and build fix their Node heap instead of inheriting the machine default', () => {
  expect(withHeavyNodeHeap(undefined)).toBe('--max-old-space-size=4096');
  expect(withHeavyNodeHeap('--enable-source-maps')).toBe('--enable-source-maps --max-old-space-size=4096');
  for (const script of ['scripts/lint.ts', 'scripts/build.ts'])
    expect([
      script,
      readFileSync(resolve(repositoryRoot, script), 'utf8').includes(
        'withHeavyNodeHeap(process.env.NODE_OPTIONS',
      ),
    ]).toEqual([script, true]);
});

// next build's TypeScript step checks the whole repository in Node and needed 5.13 GB on 2026-12-18.
test('next build runs under its own heap, above the lint heap and inside a heavy slot', async () => {
  // Loaded at run time, so on a base without the constant the assertions fail instead of the import.
  const { NEXT_BUILD_HEAP_MB } = await import('./heavy-command');
  expect(NEXT_BUILD_HEAP_MB).toBeGreaterThan(4096);
  expect(NEXT_BUILD_HEAP_MB * 1024 * 1024).toBeLessThan(START_COST.heavy);
  expect(readFileSync(resolve(repositoryRoot, 'scripts/build.ts'), 'utf8')).toContain(
    'withHeavyNodeHeap(process.env.NODE_OPTIONS, NEXT_BUILD_HEAP_MB)',
  );
  // The hosted build (vercel.json buildCommand) runs next build with the same heap.
  expect(readFileSync(resolve(repositoryRoot, 'vercel.json'), 'utf8')).toContain(
    `"buildCommand": "NODE_OPTIONS=--max-old-space-size=${NEXT_BUILD_HEAP_MB} next build"`,
  );
});

// One type-aware eslint process over the whole repository reached 3.8 GiB live of its 4 GiB heap.
test('a whole-repository lint runs in parts under a lower heap ceiling; any other lint runs once', () => {
  const whole = lintRuns(['--fix']);
  expect(whole.heapMb).toBe(3072);
  expect(whole.runs.length).toBe(WHOLE_LINT_PARTS.length);
  expect(whole.runs[0]).toEqual(['--fix', 'lib', '--ignore-pattern', 'lib/[g-z]*']);
  expect(lintRuns([]).runs.length).toBe(WHOLE_LINT_PARTS.length);
  // A formatter, an output file, a warning limit, own ignores or stdin keep eslint's one-run meaning.
  for (const args of [['components'], ['-f', 'json'], ['--max-warnings', '5'], ['--no-ignore'], ['--stdin']])
    expect([args, lintRuns(args)]).toEqual([args, { runs: [args], heapMb: 4096 }]);
});

test('CI lints two parts at a time, a shared machine one', () => {
  expect(lintLanes({ CI: 'true' })).toBe(2);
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
    'lib/f-last.ts',
    'lib/g-first/index.ts',
    'lib/m-last.ts',
    'lib/n-first/index.ts',
    'lib/s-last.ts',
    'lib/t-first/index.ts',
    'lib/time-tracking/helpers.ts',
    'lib/testing/runner/heavy-command.ts',
    'lib/_example.ts',
    'lib/2fa/login.ts',
    'lib/API/index.ts',
    'tests/golden/start.spec.ts',
    'components/k-last.ts',
    'components/l-first/index.ts',
    'components/_example.ts',
    'apps/mobile/components/shared.ts',
    'components/lib/shared.ts',
    'components/tests/shared.ts',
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

test('agent installs use the setup turn even after a room check or a change to a fresh scratch directory', () => {
  for (const command of [
    'bun install',
    'bun i --frozen-lockfile',
    'bun run room | head && bun install --frozen-lockfile',
    'bun run room --wait setup && bun install',
    'cd "$scratch" && env CI=1 bun install',
    'sh -c "bun install --ignore-scripts"',
    'bun --cwd . install',
  ])
    expect(refusal(command), command).toContain('bun scripts/install-with-room.ts');
  for (const command of [
    'bun scripts/install-with-room.ts',
    'bun install --help',
    'bun run install',
    'install -Dm644 a b',
    'bun run room',
  ])
    expect(refusal(command)).toBeUndefined();
  expect(heavyCommandRefusal('bun install', temporaryDirectory('other-project-'))).toBeUndefined();
});

test('the heavy wrapper cannot substitute a heavy slot for the setup turn', () => {
  for (const command of [
    'bun scripts/heavy.ts -- bun install --frozen-lockfile',
    'bun scripts/heavy.ts bun i',
    'bun run ./scripts/heavy.ts -- env CI=1 bun ci',
    'bun scripts/heavy.ts -- sh -c "bun run room && bun ci"',
    'bun scripts/heavy.ts -- bun add ./fixture',
  ])
    expect(refusal(command), command).toContain('bun scripts/install-with-room.ts');
  expect(refusal('bun scripts/heavy.ts -- echo "bun install"')).toBeUndefined();
});

test('the hook sends lockfile and dependency changes to the matching guarded command', () => {
  expect(refusal('bun install --lockfile-only')).toContain(
    'bun scripts/install-with-room.ts --lockfile-only',
  );
  for (const command of ['add', 'remove', 'update', 'a', 'r', 'rm', 'up']) {
    expect(refusal(`bun ${command} fixture`), command).toContain(
      `bun scripts/install-with-room.ts ${command}`,
    );
    expect(refusal(`bun scripts/install-with-room.ts ${command} fixture`)).toBeUndefined();
  }
  expect(refusal('bun scripts/install-with-room.ts --lockfile-only')).toBeUndefined();
  expect(refusal('bun run update')).toBeUndefined();
});
