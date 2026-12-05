import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fixtureFiles, spawnedFixtures } from './runner/changed-check';

// The fails-first check (safety net, enforcement ladder): a pull request that fixes a defect proves
// that its regression tests fail without the fix. It runs the PR's new or changed unit tests once in
// a throwaway checkout of the head whose source files are set back to the base. A test file that
// still passes there does not reach the behavior it names. `bun run test:fails-first` runs it;
// `file-pr` and `sol-loop` call it only for a PR that names a fixed defect, so it costs no CI time.

/** Kept at the head: test files and the test support they drive. */
const TEST_SIDE = [/\.test\.(?:ts|tsx|mjs)$/, /^lib\/testing\/fixtures\//, /^tests\//, /^supabase\/tests\//];
/** Neither test nor source: a docs edit beside a new test is no fix to set back. */
const NOT_SOURCE = [/^docs\//, /\.md$/];
/** The files `bun run test:unit` runs (scripts/run-unit-tests.ts). */
const UNIT_TEST = /^(?:lib|apps\/mobile\/src)\/.+\.test\.(?:ts|tsx|mjs)$/;
const PATHS_PER_GIT_CALL = 200;

type Change = { status: string; path: string };

export type FileVerdict =
  | { kind: 'fails'; firstFailure: string }
  | { kind: 'passes' }
  | { kind: 'unloadable'; error: string }
  | { kind: 'unknown'; tail: string };

export type FailsFirstResult =
  | { kind: 'nothing-to-check'; base: string; head: string; reason: string }
  | {
      kind: 'checked';
      base: string;
      head: string;
      revertedSourceFiles: number;
      files: { path: string; verdict: FileVerdict }[];
    };

function git(cwd: string, args: string[]): string {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${run.stderr.trim()}`);
  return run.stdout;
}

const isSource = (path: string): boolean =>
  ![...TEST_SIDE, ...NOT_SOURCE].some((pattern) => pattern.test(path));

function changedFiles(repositoryRoot: string, base: string, head: string): Change[] {
  const fields = git(repositoryRoot, ['diff', '--name-status', '--no-renames', '-z', base, head])
    .split('\0')
    .filter(Boolean);
  const changes: Change[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2)
    changes.push({ status: fields[index] ?? '', path: fields[index + 1] ?? '' });
  return changes;
}

/**
 * The changed unit test files, and those that import or spawn a changed boundary fixture. A spawned
 * fixture is found as `check:changed` finds it (lib/testing/runner/changed-check.ts).
 */
function selectTests(repositoryRoot: string, head: string, changes: Change[]): string[] {
  const present = changes.filter((change) => change.status !== 'D').map((change) => change.path);
  const tests = new Set(present.filter((path) => UNIT_TEST.test(path)));
  const changedFixtures = present.filter((path) => path.startsWith('lib/testing/fixtures/'));
  if (changedFixtures.length === 0) return [...tests].sort();
  const fixtures = fixtureFiles(
    git(repositoryRoot, ['ls-tree', '-r', '--name-only', head, '--', 'lib/testing/fixtures/']).split('\n'),
  );
  const imports = changedFixtures.map(
    (path) => `fixtures/${path.slice('lib/testing/fixtures/'.length).replace(/\.tsx?$/, '')}'`,
  );
  const grep = spawnSync(
    'git',
    [
      'grep',
      '-l',
      '-F',
      '-e',
      'fixtures/',
      '-e',
      'testing/fixtures',
      head,
      '--',
      '*.test.ts',
      '*.test.tsx',
      '*.test.mjs',
    ],
    {
      cwd: repositoryRoot,
      encoding: 'utf8',
    },
  );
  // git grep exits 1 when nothing matches; any other non-zero code is a failure.
  if (grep.status !== 0 && grep.status !== 1)
    throw new Error(`git grep for the tests that run a fixture failed: ${grep.stderr.trim()}`);
  for (const line of grep.stdout.split('\n').filter(Boolean)) {
    const test = line.slice(head.length + 1);
    if (!UNIT_TEST.test(test) || tests.has(test)) continue;
    const source = git(repositoryRoot, ['show', `${head}:${test}`]);
    if (
      imports.some((name) => source.includes(name)) ||
      spawnedFixtures(source, fixtures).some((fixture) => changedFixtures.includes(fixture))
    )
      tests.add(test);
  }
  return [...tests].sort();
}

/**
 * Reads one `bun test` run's output. Proof is Bun's full summary with a named failing test. A file
 * that does not load (its import exists only with the fix) proves no assertion, and a run without
 * the summary is unknown; neither is ever a pass.
 */
export function readVerdict(colored: string): FileVerdict {
  const output = colored.replaceAll(/\u001b\[[\d;]*m/g, '');
  const failCount = Number(/^\s*(\d+) fail$/m.exec(output)?.[1] ?? Number.NaN);
  const passCount = Number(/^\s*(\d+) pass$/m.exec(output)?.[1] ?? Number.NaN);
  const ran = /^Ran \d+ tests? across \d+ files?\. \[[\d.]+m?s\]$/m.test(output);
  // Bun counts a file that throws outside a test as an error, apart from failing tests; a fixture a
  // test spawns prints its loader's message.
  const loadError =
    /^.*(?:Cannot find (?:module|package)|Module not found|Export named .* not found|Could not resolve).*$/m.exec(
      output,
    )?.[0] ??
    (Number(/^\s*(\d+) errors?$/m.exec(output)?.[1] ?? 0) > 0 ||
    output.includes('# Unhandled error between tests')
      ? (/^error: .*$/m.exec(output)?.[0] ?? 'the file did not load')
      : undefined);
  const failedTest = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/m.exec(output)?.[1];
  if (ran && failCount > 0 && loadError !== undefined) return { kind: 'unloadable', error: loadError.trim() };
  if (ran && failCount > 0 && failedTest !== undefined) return { kind: 'fails', firstFailure: failedTest };
  if (ran && failCount === 0 && passCount > 0) return { kind: 'passes' };
  return { kind: 'unknown', tail: output.trim().split('\n').slice(-5).join('\n') };
}

/** Links the main checkout's dependencies, keeping workspace links relative to the new checkout. */
function linkDependencies(repositoryRoot: string, checkout: string): void {
  const source = join(repositoryRoot, 'node_modules');
  if (!existsSync(source)) return;
  const linkEntries = (from: string, to: string, depth: number): void => {
    mkdirSync(to, { recursive: true });
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      const target = join(to, entry.name);
      if (entry.isSymbolicLink()) symlinkSync(readlinkSync(join(from, entry.name)), target);
      else if (depth === 0 && entry.name.startsWith('@')) linkEntries(join(from, entry.name), target, 1);
      else symlinkSync(join(from, entry.name), target);
    }
  };
  linkEntries(source, join(checkout, 'node_modules'), 0);
}

function setSourceBackToBase(checkout: string, base: string, source: Change[]): void {
  const atBase = source.filter((change) => change.status !== 'A').map((change) => change.path);
  for (let index = 0; index < atBase.length; index += PATHS_PER_GIT_CALL)
    git(checkout, ['checkout', base, '--', ...atBase.slice(index, index + PATHS_PER_GIT_CALL)]);
  for (const change of source.filter((entry) => entry.status === 'A'))
    rmSync(resolve(checkout, change.path), { force: true });
}

function testEnvironment(): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  // The checkout's runner takes its own workspace lock and progress file.
  for (const name of Object.keys(environment)) if (name.startsWith('WERKFLOW_')) delete environment[name];
  delete environment.FORCE_COLOR;
  return { ...environment, NO_COLOR: '1' };
}

export function runFailsFirst(input: {
  repositoryRoot: string;
  base: string;
  head: string;
  /** Test files to run instead of the changed ones. */
  tests: string[];
  /** Where the throwaway checkout goes: never the shared /tmp of an agent machine. */
  checkoutParent: string;
  /** The command that runs one unit test file, given as the last argument. */
  testCommand: string[];
}): FailsFirstResult {
  const base = git(input.repositoryRoot, ['rev-parse', '--verify', `${input.base}^{commit}`]).trim();
  const head = git(input.repositoryRoot, ['rev-parse', '--verify', `${input.head}^{commit}`]).trim();
  const changes = changedFiles(input.repositoryRoot, base, head);
  const source = changes.filter((change) => isSource(change.path));
  const tests = input.tests.length
    ? input.tests.map((path) => path.replace(/^\.\//, ''))
    : selectTests(input.repositoryRoot, head, changes);
  if (tests.length === 0)
    return {
      kind: 'nothing-to-check',
      base,
      head,
      reason:
        'The PR changes no unit test. Name the regression test as an argument, or prove an SQL or browser test fails without the fix by hand and record the command and its failure.',
    };
  if (source.length === 0)
    return {
      kind: 'nothing-to-check',
      base,
      head,
      reason: 'The PR changes no source file, so there is no fix to set back.',
    };

  mkdirSync(input.checkoutParent, { recursive: true });
  const folder = mkdtempSync(join(input.checkoutParent, 'fails-first-'));
  const checkout = join(folder, 'checkout');
  try {
    git(input.repositoryRoot, ['worktree', 'add', '--quiet', '--detach', checkout, head]);
    linkDependencies(input.repositoryRoot, checkout);
    setSourceBackToBase(checkout, base, source);
    const [command = 'bun', ...commandArguments] = input.testCommand;
    const files = tests.map((path) => {
      const run = spawnSync(command, [...commandArguments, `./${path}`], {
        cwd: checkout,
        encoding: 'utf8',
        env: testEnvironment(),
        maxBuffer: 64 * 1024 * 1024,
      });
      return { path, verdict: readVerdict(`${run.stdout}\n${run.stderr}`) };
    });
    return { kind: 'checked', base, head, revertedSourceFiles: source.length, files };
  } finally {
    if (existsSync(checkout))
      spawnSync('git', ['worktree', 'remove', '--force', checkout], { cwd: input.repositoryRoot });
    rmSync(folder, { recursive: true, force: true });
    spawnSync('git', ['worktree', 'prune'], { cwd: input.repositoryRoot });
  }
}

const short = (sha: string): string => sha.slice(0, 9);

/** The Markdown block for the PR body. */
export function formatFailsFirst(result: FailsFirstResult): string {
  const lines = [
    '#### Fails-first check (safety net)',
    '',
    `Base \`${short(result.base)}\`, head \`${short(result.head)}\`.`,
  ];
  if (result.kind === 'nothing-to-check') return [...lines, '', `Not checked: ${result.reason}`].join('\n');
  lines.push(
    `Source files set back to the base: ${result.revertedSourceFiles}. Each test file runs once on them.`,
    '',
    "| Test file | On the base's source |",
    '| --- | --- |',
  );
  for (const { path, verdict } of result.files) {
    const cell =
      verdict.kind === 'fails'
        ? `fails: ${verdict.firstFailure}`
        : verdict.kind === 'passes'
          ? '**passes**'
          : verdict.kind === 'unloadable'
            ? `**did not load**: ${verdict.error}`
            : `**did not run**: ${verdict.tail.replaceAll('\n', ' ')}`;
    lines.push(`| \`${path}\` | ${cell.replaceAll('|', '\\|')} |`);
  }
  if (result.files.some(({ verdict }) => verdict.kind !== 'fails'))
    lines.push(
      '',
      'A test file that passes without the fix does not prove it: make its test reach the trigger and inspect the outcome, then run `bun run test:fails-first` again. To check only the regression tests, name them: `bun run test:fails-first -- <test file>`. A file that does not load without the fix proves no assertion: import only what the base has, or record a failing run without the fix by hand.',
    );
  return lines.join('\n');
}

/** 0 when every test file fails on the base's source, 1 when one passes or did not run, 2 when nothing was checked. */
export function failsFirstExitCode(result: FailsFirstResult): number {
  if (result.kind === 'nothing-to-check') return 2;
  return result.files.every(({ verdict }) => verdict.kind === 'fails') ? 0 : 1;
}
