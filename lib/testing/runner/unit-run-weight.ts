/**
 * Which unit run takes one of the machine's heavy slots (heavy-slot.ts).
 *
 * The number of files does not say what a run costs. Most convention tests parse the whole source tree,
 * and one `bun test` process keeps what each of them read. Peaks on the VM on 2026-12-23: all 91
 * convention files 3.75 GiB in 436 s, 20 of them 0.6 to 1.1 GiB, the heaviest single one 1.7, and the 62
 * files of lib/time-tracking 0.12. That day a bare `bun test lib/conventions/` held 3.9 GB beside another
 * worktree's `check:changed` on the 16 GB PC, and the machine stalled (werk-flow/werkflow-app#1263).
 *
 * Only Node built-ins: scripts/unit-test-preload.ts loads this module into every `bun test` process.
 */
import { relative, resolve } from 'node:path';

/** Set in a heavy slot's owner, so a command it starts reuses that slot. */
export const HEAVY_SLOT_VARIABLE = 'WERKFLOW_HEAVY_SLOT';

const CONVENTION_TESTS = 'lib/conventions/';
/** A run of more convention test files than this takes a heavy slot. */
export const BROAD_CONVENTION_FILES = 20;

/** Whether a repository-relative test file is a convention test. */
export const isConventionTest = (file: string): boolean => file.startsWith(CONVENTION_TESTS);

/** `bun test` flags that take the next word as their value. */
const VALUE_FLAGS = new Set([
  '-t',
  '--test-name-pattern',
  '--timeout',
  '--preload',
  '--reporter',
  '--reporter-outfile',
  '--seed',
  '--max-concurrency',
  '--coverage-reporter',
  '--coverage-dir',
  '--path-ignore-patterns',
  '--shard',
  '--timings',
]);

/**
 * The files of `testFiles` (repository-relative) that `bun test` runs for these arguments. As Bun reads
 * them, a word that starts with `./`, `../` or `/` is a file or folder, any other word matches inside the path,
 * and without such a word every file runs.
 */
export function selectedUnitFiles(
  args: readonly string[],
  testFiles: readonly string[],
  repositoryRoot: string,
): string[] {
  const filters = args.filter(
    (arg, index) => !arg.startsWith('-') && !VALUE_FLAGS.has(args[index - 1] ?? ''),
  );
  if (!filters.length) return [...testFiles];
  const matches = (file: string, filter: string): boolean => {
    if (!/^\.{0,2}\//.test(filter)) return file.includes(filter);
    const path = relative(repositoryRoot, resolve(repositoryRoot, filter));
    return path === '' || file === path || file.startsWith(`${path}/`);
  };
  return testFiles.filter((file) => filters.some((filter) => matches(file, filter)));
}

export const isBroadUnitRun = (files: readonly string[]): boolean =>
  files.filter(isConventionTest).length > BROAD_CONVENTION_FILES;

/**
 * The processes of a whole-suite run, each with its files in their order: the product's tests, then the
 * tests of the test tooling, which mostly wait for the processes they start. CI runs both at once
 * (scripts/run-unit-tests.ts). As one process the suite held the build back for 6 minutes on a runner
 * with an idle core (werk-flow/werkflow-planning#1228).
 */
export const unitRunParts = (files: readonly string[]): string[][] => {
  const isTooling = (file: string): boolean => file.startsWith('./lib/testing/');
  return [files.filter((file) => !isTooling(file)), files.filter(isTooling)].filter((part) => part.length);
};

/** Whether this process may run any number of convention tests: on CI, or inside a heavy slot. */
export const mayRunBroadly = (environment: Readonly<Record<string, string | undefined>>): boolean =>
  environment.CI === 'true' || Boolean(environment[HEAVY_SLOT_VARIABLE]);

export const BROAD_RUN_REFUSAL = `Refused: this \`bun test\` runs more than ${BROAD_CONVENTION_FILES} convention tests outside the machine-wide heavy slots; all of them take about 4 GB. Run \`bun run test:unit <paths>\`, which waits for a slot (lib/testing/runner/unit-run-weight.ts).`;
