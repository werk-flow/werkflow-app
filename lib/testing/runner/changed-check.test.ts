import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import {
  changedCheckPlan,
  isChangedCheckFile,
  unitTestImportGraph,
  unitTestSourcesOf,
} from './changed-check';

test('formats and lints changed sources and runs the unit tests beside changed modules', () => {
  const changed = [
    'lib/a/rule.ts',
    'lib/b/view.tsx',
    'lib/c/own.test.ts',
    'lib/d/untested.ts',
    'components/x.tsx',
    'docs/README.md',
    'package.json',
  ];
  const existing = new Set([...changed, 'lib/a/rule.test.ts', 'lib/b/view.test.tsx']);
  const plan = changedCheckPlan(changed, (file) => existing.has(file));
  expect(plan.unitTests).toEqual(['./lib/a/rule.test.ts', './lib/b/view.test.tsx', './lib/c/own.test.ts']);
  expect(plan.linted).toEqual([
    'lib/a/rule.ts',
    'lib/b/view.tsx',
    'lib/c/own.test.ts',
    'lib/d/untested.ts',
    'components/x.tsx',
  ]);
  expect(plan.formatted).toContain('package.json');
  expect(plan.formatted).not.toContain('docs/README.md');
});

test('a file outside lib/ runs the unit tests that name it or its folder by path', () => {
  const sources = new Map([
    ['lib/conventions/scripts.test.ts', "readRepositoryFile('package.json')"],
    ['lib/testing/specs.test.ts', "readdirSync(join(root, 'tests/audit'))"],
    ['lib/testing/unrelated.test.ts', "const name = 'tests';"],
  ]);
  const plan = (changed: string[]): string[] => changedCheckPlan(changed, () => false, sources).unitTests;
  // #386: a preload in a package script broke a convention test that check:changed never ran.
  expect(plan(['package.json'])).toEqual(['./lib/conventions/scripts.test.ts']);
  // #366: a new audit spec broke a convention test that scans tests/audit.
  expect(plan(['tests/audit/visual/acceptance-pages.spec.ts'])).toEqual(['./lib/testing/specs.test.ts']);
  expect(plan(['tests/golden/p1-01.spec.ts', 'docs/README.md'])).toEqual([]);
});

test('a tracked unit test deleted before it is staged is not read', () => {
  const read = (file: string): string => {
    if (file === 'lib/a/gone.test.ts') throw new Error(`ENOENT: ${file}`);
    return 'source';
  };
  const sources = unitTestSourcesOf(
    ['lib/a/gone.test.ts', 'lib/a/kept.test.ts'],
    (file) => file !== 'lib/a/gone.test.ts',
    read,
  );
  expect([...sources.keys()]).toEqual(['lib/a/kept.test.ts']);
});

test('a directory replacing a tracked test is omitted from source reads and command arguments', () => {
  const root = temporaryDirectory('changed-check-files-');
  const removed = 'lib/removed.test.ts';
  const kept = 'lib/kept.test.ts';
  mkdirSync(join(root, removed), { recursive: true });
  writeFileSync(join(root, kept), 'test source');
  const isFile = (file: string): boolean => isChangedCheckFile(root, file);
  const sources = unitTestSourcesOf([removed, kept], isFile, (file) =>
    readFileSync(join(root, file), 'utf8'),
  );
  expect([...sources.keys()]).toEqual([kept]);
  expect(changedCheckPlan([removed, kept], isFile, sources, root)).toEqual({
    formatted: [kept],
    linted: [kept],
    unitTests: [`./${kept}`],
  });
});

test('a changed offer component selects the EmptyState copy test that scans its source', () => {
  const copyTest = 'lib/ui/empty-state-copy.test.ts';
  const cacheTest = 'lib/data/read-request-cache.test.ts';
  const sources = new Map([
    [copyTest, readFileSync(new URL('../../ui/empty-state-copy.test.ts', import.meta.url), 'utf8')],
    [cacheTest, readFileSync(new URL('../../data/read-request-cache.test.ts', import.meta.url), 'utf8')],
  ]);
  const selected = (file: string): string[] => changedCheckPlan([file], () => false, sources).unitTests;
  expect(selected('components/angebote/offer-header-dialog.tsx')).toEqual([`./${copyTest}`]);
  expect(selected('components/angebote/offer-header-facts.tsx')).toEqual([`./${copyTest}`]);
  expect(selected('components/angebote/offer-skonto-tier-fields.tsx')).toEqual([`./${copyTest}`]);
  expect(selected('app/(app)/angebote/page.tsx')).toEqual([`./${cacheTest}`, `./${copyTest}`]);
  expect(selected('lib/data/cached.ts')).toEqual([`./${cacheTest}`]);
  expect(selected('components/angebote/offer-helpers.ts')).toEqual([]);
  expect(selected('tests/ui-contracts/offers-boundaries.tsx')).toEqual([]);
  expect(selected('scripts/check-changed.ts')).toEqual([]);

  const deleted = changedCheckPlan(
    ['components/anfragen/request-customer-card.tsx', 'lib/a/removed.test.ts'],
    () => false,
    sources,
  );
  expect(deleted).toEqual({ formatted: [], linted: [], unitTests: [`./${cacheTest}`, `./${copyTest}`] });
});

test('a glob selects files relative to its literal cwd, and an unknown cwd selects none', () => {
  const sources = new Map([
    ['lib/scoped.test.ts', "new Bun.Glob('**/*.tsx').scanSync({cwd: 'components/angebote'})"],
    ['lib/default.test.ts', "new Bun.Glob('app/**/*.tsx').scanSync()"],
    ['lib/dynamic.test.ts', "new Bun.Glob('**/*.tsx').scanSync({cwd: fixturesDir()})"],
  ]);
  const selected = (path: string): string[] => changedCheckPlan([path], () => true, sources).unitTests;
  expect(selected('components/angebote/offer-header-dialog.tsx')).toEqual(['./lib/scoped.test.ts']);
  expect(selected('app/(app)/angebote/page.tsx')).toEqual(['./lib/default.test.ts']);
  expect(selected('components/anfragen/request-customer-card.tsx')).toEqual([]);
});

test('a change without sources runs no unit test', () => {
  expect(changedCheckPlan(['docs/README.md'], () => true)).toEqual({
    formatted: [],
    linted: [],
    unitTests: [],
  });
});

test('a change in a workspace package runs the unit tests that reach it, through an import or a fixture they spawn', () => {
  const root = resolve(import.meta.dir, '../../..');
  const tests = [
    'lib/field-sync/operations-http.test.ts',
    'lib/field-sync/work-artifact-draft-http.test.ts',
    'lib/field-sync/today-http.test.ts',
    'lib/field-sync/device/today-store.test.ts',
    'lib/inventory/line-amount.test.ts',
    'lib/ai/turn-route.test.ts',
    'lib/jobs/instruction-items-actions.test.ts',
  ];
  const sources = new Map(tests.map((file) => [file, readFileSync(resolve(root, file), 'utf8')]));
  const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  const graph = unitTestImportGraph(root, listed, sources);
  const plan = (changed: string[]): string[] =>
    changedCheckPlan(changed, () => false, sources, root, graph).unitTests;
  expect(plan(['packages/contracts/src/operations.ts'])).toEqual([
    './lib/field-sync/operations-http.test.ts',
    './lib/field-sync/work-artifact-draft-http.test.ts',
  ]);
  expect(plan(['packages/contracts/src/today.ts'])).toEqual([
    './lib/field-sync/device/today-store.test.ts',
    './lib/field-sync/today-http.test.ts',
  ]);
  // turn-route.test.ts builds its fixture path from a name it passes as a string literal.
  expect(plan(['packages/contracts/src/zod.ts'])).toContain('./lib/ai/turn-route.test.ts');
  // instruction-items-actions.test.ts passes the fixture folder and file name as separate arguments.
  expect(plan(['packages/contracts/src/zod.ts'])).toContain('./lib/jobs/instruction-items-actions.test.ts');
  expect(plan(['packages/contracts/src/zod.ts'])).not.toContain('./lib/inventory/line-amount.test.ts');
});

test('every source extension a package may hold is formatted and linted', () => {
  const sources = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'].map(
    (extension) => `packages/contracts/src/a.${extension}`,
  );
  const plan = changedCheckPlan(sources, () => true);
  expect(plan.linted).toEqual(sources);
  expect(plan.formatted).toEqual(sources);
});

test('a test that reaches a package through an export the graph cannot follow runs for any change in that package', () => {
  const manifest = 'packages/contracts/package.json';
  const graph = new Map<string, string[]>([
    ['lib/a/conditional.test.ts', ['<unknown-import-dependency>', manifest]],
    ['lib/b/plain.test.ts', ['packages/contracts/src/today.ts', manifest]],
    ['lib/c/other.test.ts', ['<unknown-import-dependency>']],
  ]);
  const sources = new Map([...graph.keys()].map((test) => [test, '']));
  expect(
    changedCheckPlan(['packages/contracts/src/zod.ts'], () => false, sources, '.', graph).unitTests,
  ).toEqual(['./lib/a/conditional.test.ts']);
});

test('a changed package module selects its adjacent package test', () => {
  const testFile = 'packages/domain/src/berlin.test.ts';
  const plan = changedCheckPlan(['packages/domain/src/berlin.ts'], (file) => file === testFile);
  expect(plan.unitTests).toContain(`./${testFile}`);
});
