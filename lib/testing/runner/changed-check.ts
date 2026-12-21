import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { UNKNOWN_IMPORT_DEPENDENCY, sourceImportGraph } from '../evidence/group-evidence';
import { UNIT_TEST, scannerTestsFor } from './convention-test-inputs';
import { namesFileOutsideLib } from './repository-listing-guard';
import { errorCode } from './error-code';

/** Git pathspecs of the sources selection reads: the unit tests and the modules they may import. */
export const SELECTION_SOURCES = [
  'lib/*.ts',
  'lib/*.tsx',
  'lib/*.mjs',
  'packages/*.ts',
  'packages/*.tsx',
  'packages/*.mjs',
  'apps/mobile/src/*.ts',
  'apps/mobile/src/*.tsx',
  'tests/*.ts',
  'scripts/*.ts',
  'eslint-rules/*.mjs',
];

/** The branch a change merges into when neither `--base` nor an open pull request names one. */
const DEFAULT_BASE_BRANCH = 'main';
/** The ref of that default branch, which Boat's selection diffs a checkout's commits from. */
export const CHANGED_CHECK_BASE = `origin/${DEFAULT_BASE_BRANCH}`;
const USAGE = 'Usage: bun run check:changed [--base <branch>]';

/**
 * The branch `check:changed` compares with: `--base <branch>`, else the base of the branch's open
 * pull request, else main. A PR into another branch, such as an epic's, is checked against that
 * branch, as CI checks it.
 */
export function changedCheckBaseBranch(
  argv: readonly string[],
  pullRequestBase: () => string | null,
): { branch: string; source: 'argument' | 'pull request' | 'default' } {
  if (argv.length > 0) {
    const [flag = '', value] = argv;
    const named =
      argv.length === 2 && flag === '--base'
        ? value
        : argv.length === 1
          ? /^--base=(.+)$/.exec(flag)?.[1]
          : undefined;
    if (!named) throw new Error(USAGE);
    return { branch: named.replace(/^origin\//, ''), source: 'argument' };
  }
  const fromPullRequest = pullRequestBase();
  if (fromPullRequest) return { branch: fromPullRequest, source: 'pull request' };
  return { branch: DEFAULT_BASE_BRANCH, source: 'default' };
}

/**
 * The commit `check:changed` diffs from: the tip of `origin/<branch>`, fetched now. CI checks a pull
 * request merged with its base branch's tip, so a HEAD that lacks that tip is refused: its diff
 * would hold the base's newer commits, and the check would miss the rules they added. A failed
 * fetch is refused too, since the last fetched tip may be one HEAD already holds.
 */
export function changedCheckBaseCommit(repositoryRoot: string, branch: string): string {
  const ref = `origin/${branch}`;
  const git = (...args: string[]) => spawnSync('git', args, { cwd: repositoryRoot, encoding: 'utf8' });
  // An explicit destination: a clone that tracks fewer branches would leave the ref behind.
  const fetched = git('fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/${ref}`);
  if (fetched.status !== 0)
    throw new Error(
      `git fetch origin ${branch} failed (${fetched.error?.message ?? fetched.stderr.trim()}); the check needs the base's current tip.`,
    );
  const tip = git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  if (tip.status !== 0) throw new Error(`git has no ${ref}; run git fetch origin ${branch}.`);
  const commit = tip.stdout.trim();
  if (git('merge-base', '--is-ancestor', commit, 'HEAD').status !== 0)
    throw new Error(
      `HEAD lacks the tip of ${ref} (${commit.slice(0, 12)}), which CI merges in before it checks. Merge ${ref}, then run check:changed again.`,
    );
  return commit;
}

const FORMATTED = /\.(?:ts|tsx|mts|cts|mjs|js|jsx|cjs|json|jsonc|css)$/;
const LINTED = /\.(?:ts|tsx|mts|cts|mjs|js|jsx|cjs)$/;
const SOURCE = /^((?:lib|packages|apps\/mobile\/src)\/.+)\.(?:ts|tsx|mjs)$/;
const WORKSPACE_PACKAGE_FILE = /^packages\//;
/** A fixture a unit test runs by its path (`Bun.spawn`), never by an import. */
const SPAWNED_FIXTURE = /fixtures\/([\w.-]+\.tsx?)['"`]/g;
/** A fixture path a test builds from parts, such as `fixtures/${name}.ts` or `'fixtures', fileName`. */
const FIXTURE_FOLDER = /testing\/fixtures(?:\/\$\{|['"`])/;
const FIXTURE_DIRECTORY = 'lib/testing/fixtures/';

export type ChangedCheckPlan = {
  formatted: string[];
  linted: string[];
  /**
   * Changed tests, tests beside changed modules, tests that declare a scan of changed files or name
   * one by path outside lib/, and tests that reach a changed workspace package file, in the
   * runner's sorted order.
   */
  unitTests: string[];
};

/**
 * The fixtures under lib/testing/fixtures/ a unit test's source runs by their path. A path built
 * from parts counts each fixture whose name the source spells as a string, or every fixture when it
 * names none.
 */
export function spawnedFixtures(source: string, fixtures: readonly string[]): string[] {
  const spelled = [...source.matchAll(SPAWNED_FIXTURE)].map(([, name]) => `${FIXTURE_DIRECTORY}${name}`);
  if (!FIXTURE_FOLDER.test(source)) return spelled;
  const named = fixtures.filter((fixture) => {
    const file = fixture.slice(FIXTURE_DIRECTORY.length);
    const names = [file, file.replace(/\.tsx?$/, '')];
    return names.some((name) => ["'", '"', '`'].some((quote) => source.includes(`${quote}${name}${quote}`)));
  });
  return [...spelled, ...(spelled.length + named.length > 0 ? named : fixtures)];
}

/** The fixture files directly under lib/testing/fixtures/. */
export function fixtureFiles(files: Iterable<string>): string[] {
  return [...files].filter(
    (file) =>
      file.startsWith(FIXTURE_DIRECTORY) && /^[\w.-]+\.tsx?$/.test(file.slice(FIXTURE_DIRECTORY.length)),
  );
}

/**
 * The import graph of the unit tests and the fixtures they spawn, through the workspace packages
 * they import. `listed` holds every repository file an import may reach.
 */
export function unitTestImportGraph(
  repositoryRoot: string,
  listed: readonly string[],
  unitTestSources: ReadonlyMap<string, string>,
): Map<string, string[]> {
  const fixtures = fixtureFiles(listed);
  const entries = [...unitTestSources]
    .filter(([file]) => UNIT_TEST.test(file))
    .flatMap(([test, source]) => [test, ...spawnedFixtures(source, fixtures)]);
  return sourceImportGraph(repositoryRoot, listed, entries);
}

/** Every file of `graph` that imports one of `files`, directly or through others, and `files` themselves. */
function importersOf(graph: ReadonlyMap<string, readonly string[]>, files: readonly string[]): Set<string> {
  const importers = new Map<string, string[]>();
  for (const [file, imports] of graph)
    for (const imported of imports) importers.set(imported, [...(importers.get(imported) ?? []), file]);
  const reached = new Set(files);
  const pending = [...files];
  for (let file = pending.pop(); file !== undefined; file = pending.pop())
    for (const importer of importers.get(file) ?? [])
      if (!reached.has(importer)) {
        reached.add(importer);
        pending.push(importer);
      }
  return reached;
}

/** The unit tests that reach one of the changed workspace package files, by import or through a spawned fixture. */
function unitTestsReaching(
  changed: readonly string[],
  unitTestSources: ReadonlyMap<string, string>,
  graph: ReadonlyMap<string, readonly string[]>,
): string[] {
  const packageFiles = changed.filter((file) => WORKSPACE_PACKAGE_FILE.test(file));
  if (packageFiles.length === 0) return [];
  // An import of a changed package that the graph cannot follow to a file may reach any of its files.
  const manifests = new Set(
    packageFiles.map((file) => file.split('/').slice(0, 2).join('/') + '/package.json'),
  );
  const unfollowed = [...graph]
    .filter(
      ([, imports]) =>
        imports.includes(UNKNOWN_IMPORT_DEPENDENCY) && imports.some((file) => manifests.has(file)),
    )
    .map(([file]) => file);
  const reached = importersOf(graph, [...packageFiles, ...unfollowed]);
  const fixtures = fixtureFiles(graph.keys());
  return [...unitTestSources]
    .filter(
      ([test, source]) =>
        UNIT_TEST.test(test) &&
        (reached.has(test) || spawnedFixtures(source, fixtures).some((file) => reached.has(file))),
    )
    .map(([test]) => test);
}

/** Only regular files can be read as test sources or passed to a check. */
export function isChangedCheckFile(repositoryRoot: string, file: string): boolean {
  try {
    return statSync(resolve(repositoryRoot, file), { throwIfNoEntry: false })?.isFile() ?? false;
  } catch (error) {
    if (errorCode(error) === 'ENOTDIR') return false;
    throw error;
  }
}

/**
 * Read listed tests and scanner helpers that are still on disk. A tracked file can be deleted or
 * moved before it is staged.
 */
export function testSelectionSourcesOf(
  listed: readonly string[],
  exists: (file: string) => boolean,
  read: (file: string) => string,
): Map<string, string> {
  return new Map(listed.filter(exists).map((file) => [file, read(file)]));
}

/** What `check:changed` runs for a set of changed files, each relative to the repository root. */
export function changedCheckPlan(
  changed: readonly string[],
  exists: (file: string) => boolean,
  selectionSources: ReadonlyMap<string, string> = new Map(),
  importGraph: ReadonlyMap<string, readonly string[]> = new Map(),
): ChangedCheckPlan {
  const unitTests = new Set<string>(unitTestsReaching(changed, selectionSources, importGraph));
  for (const file of changed) {
    if (UNIT_TEST.test(file)) {
      if (exists(file)) unitTests.add(file);
      continue;
    }
    const stem = SOURCE.exec(file)?.[1];
    if (!stem) continue;
    for (const extension of ['ts', 'tsx', 'mjs']) {
      const candidate = `${stem}.test.${extension}`;
      if (exists(candidate)) unitTests.add(candidate);
    }
  }
  // A test can read a file outside lib/ by its path; one that scans folders declares them.
  for (const [test, source] of selectionSources)
    if (UNIT_TEST.test(test) && changed.some((file) => namesFileOutsideLib(source, file)))
      unitTests.add(test);
  for (const test of scannerTestsFor(changed, selectionSources)) unitTests.add(test);
  const present = changed.filter(exists);
  return {
    formatted: present.filter((file) => FORMATTED.test(file)),
    linted: present.filter((file) => LINTED.test(file)),
    unitTests: [...unitTests].map((file) => `./${file}`).sort(),
  };
}
