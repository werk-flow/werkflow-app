import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { specifiedFiles } from '../../conventions/module-specifier';
import { UNKNOWN_IMPORT_DEPENDENCY, sourceImportGraph } from '../evidence/group-evidence';
import { changedDependencyInputs } from '../publication/dependency-audit';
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

/** The branch `check:changed` compares with: the merge base of HEAD and this ref. */
export const CHANGED_CHECK_BASE = 'origin/main';

const FORMATTED = /\.(?:ts|tsx|mts|cts|mjs|js|jsx|cjs|json|jsonc|css)$/;
const LINTED = /\.(?:ts|tsx|mts|cts|mjs|js|jsx|cjs)$/;
const SOURCE = /^((?:lib|packages|apps\/mobile\/src)\/.+)\.(?:ts|tsx|mjs)$/;
const WORKSPACE_PACKAGE_FILE = /^packages\//;
/** A fixture a unit test runs by its path (`Bun.spawn`), never by an import. */
const SPAWNED_FIXTURE = /fixtures\/([\w.-]+\.tsx?)['"`]/g;
/** A fixture path a test builds from parts, such as `fixtures/${name}.ts` or `'fixtures', fileName`. */
const FIXTURE_FOLDER = /testing\/fixtures(?:\/\$\{|['"`])/;
const FIXTURE_DIRECTORY = 'lib/testing/fixtures/';
/** The module a `mock.module` call replaces: a specifier, or a path resolved from a folder. */
const MOCKED_MODULE = /\bmock\.module\(\s*(resolve\([\w.]+,\s*)?['"]([^'"\n]+)['"]/g;

/** A file whose tests are found through the import graph: a workspace package's file or a test fixture. */
export const isFollowedByImport = (file: string): boolean =>
  WORKSPACE_PACKAGE_FILE.test(file) || file.startsWith(FIXTURE_DIRECTORY);

export type ChangedCheckPlan = {
  formatted: string[];
  linted: string[];
  /** Whether the change answers for the advisories of its dependency tree. */
  auditsDependencies: boolean;
  /**
   * Changed tests, tests beside changed modules, tests that declare a scan of changed files or name
   * one by path outside lib/, tests that replace one with `mock.module`, and tests that reach a
   * changed workspace package file or test fixture, in the runner's sorted order.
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

/** The unit tests that reach a changed workspace package file or test fixture, by import or through a spawned fixture. */
function unitTestsReaching(
  changed: readonly string[],
  unitTestSources: ReadonlyMap<string, string>,
  graph: ReadonlyMap<string, readonly string[]>,
): string[] {
  const followed = changed.filter(isFollowedByImport);
  if (followed.length === 0) return [];
  // An import of a changed package that the graph cannot follow to a file may reach any of its files.
  const manifests = new Set(
    followed
      .filter((file) => WORKSPACE_PACKAGE_FILE.test(file))
      .map((file) => file.split('/').slice(0, 2).join('/') + '/package.json'),
  );
  const unfollowed = [...graph]
    .filter(
      ([, imports]) =>
        imports.includes(UNKNOWN_IMPORT_DEPENDENCY) && imports.some((file) => manifests.has(file)),
    )
    .map(([file]) => file);
  const reached = importersOf(graph, [...followed, ...unfollowed]);
  // A deleted or renamed fixture is in no graph, but a test may still start it by its old name.
  return unitTestsRunning(reached, unitTestSources, fixtureFiles(new Set([...graph.keys(), ...followed])));
}

/** The unit tests among `files`, and those that spawn a fixture among them. */
function unitTestsRunning(
  files: ReadonlySet<string>,
  sources: ReadonlyMap<string, string>,
  fixtures: readonly string[],
): string[] {
  return [...sources]
    .filter(
      ([test, source]) =>
        UNIT_TEST.test(test) &&
        (files.has(test) || spawnedFixtures(source, fixtures).some((file) => files.has(file))),
    )
    .map(([test]) => test);
}

/**
 * The unit tests that replace a changed file with `mock.module`, themselves or in a fixture they
 * spawn: the replacement can lack an export the change adds.
 */
function unitTestsMocking(changed: readonly string[], sources: ReadonlyMap<string, string>): string[] {
  const mocking = new Set<string>();
  for (const [file, source] of sources) {
    // `resolve(root, 'lib/x.ts')` starts at the repository root, as `@/lib/x.ts` does.
    const specifiers = [...source.matchAll(MOCKED_MODULE)].map(([, resolved, path = '']) =>
      resolved && !path.startsWith('.') ? `@/${path}` : path,
    );
    if (specifiedFiles(file, specifiers).some((path) => changed.includes(path))) mocking.add(file);
  }
  return unitTestsRunning(mocking, sources, fixtureFiles(sources.keys()));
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
  const unitTests = new Set<string>([
    ...unitTestsReaching(changed, selectionSources, importGraph),
    ...unitTestsMocking(changed, selectionSources),
  ]);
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
    auditsDependencies: changedDependencyInputs(changed).length > 0,
    unitTests: [...unitTests].map((file) => `./${file}`).sort(),
  };
}
