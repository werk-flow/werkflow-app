// Rule test: a unit test that scans repository files declares its inputs, as the selector cannot infer them.
// check:changed scans **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs} packages/contracts/**
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import {
  changedCheckPlan,
  isChangedCheckFile,
  testSelectionSourcesOf,
  unitTestImportGraph,
} from './changed-check';

test('a file outside lib/ runs the unit tests that name it or its folder by path', () => {
  const sources = new Map([
    ['lib/conventions/scripts.test.ts', "readRepositoryFile('package.json')"],
    ['lib/testing/specs.test.ts', "readFileSync(join(root, 'tests/audit', name))"],
    ['lib/testing/unrelated.test.ts', "const name = 'tests';"],
  ]);
  const plan = (changed: string[]): string[] => changedCheckPlan(changed, () => false, sources).unitTests;
  // #386: a preload in a package script broke a convention test that check:changed never ran.
  expect(plan(['package.json'])).toEqual(['./lib/conventions/scripts.test.ts']);
  // #366: a new audit spec broke a convention test that reads tests/audit.
  expect(plan(['tests/audit/visual/acceptance-pages.spec.ts'])).toEqual(['./lib/testing/specs.test.ts']);
  expect(plan(['tests/golden/p1-01.spec.ts', 'docs/README.md'])).toEqual([]);
});

const repositoryRoot = resolve(import.meta.dir, '../../..');
const conventionSources = testSelectionSourcesOf(
  [...new Bun.Glob('lib/conventions/**/*.{ts,tsx,mjs}').scanSync({ cwd: repositoryRoot })],
  (file) => isChangedCheckFile(repositoryRoot, file),
  (file) => readFileSync(resolve(repositoryRoot, file), 'utf8'),
);

test('a unit test outside lib/conventions runs for the inputs it declares', () => {
  // #912: a Server Action without a boundary fixture passed check:changed, as nothing selected the
  // boundary coverage test that walks the product folders.
  const walker = 'lib/security/boundary-coverage.test.ts';
  const sources = new Map([
    [walker, "// check:changed scans lib/**/*.ts\nreaddirSync(resolve(root, 'lib'));"],
  ]);
  const select = (file: string): string[] => changedCheckPlan([file], () => false, sources).unitTests;
  expect(select('lib/inventory/actions.ts')).toEqual([`./${walker}`]);
  expect(select('docs/README.md')).toEqual([]);
});

test.each([
  ['an import', "import { routes } from './middle'; routes();"],
  ['a dynamic import', "const { routes } = await import('./middle'); routes();"],
  ['a require', "const { routes } = require('./middle'); routes();"],
])('a test inherits the declaration of a helper it reaches through %s and other modules', (_, test) => {
  const sources = new Map([
    [
      'lib/orders/helper.tsx',
      "// check:changed scans app/**\nexport function routes() { return readdirSync('app'); }",
    ],
    ['lib/orders/middle.ts', "export { routes } from './helper';"],
    ['lib/orders/routes.test.ts', test],
  ]);
  const select = (file: string): string[] => changedCheckPlan([file], () => false, sources).unitTests;
  expect(select('app/x/page.tsx')).toEqual(['./lib/orders/routes.test.ts']);
  expect(select('components/x.tsx')).toEqual([]);
});

test('a test inherits the declaration of a helper outside lib and through an import cycle', () => {
  const sources = new Map([
    [
      'tests/audit/support/sets.ts',
      "// check:changed scans tests/audit/support/sets/*.ts\nimport { named } from './names'; export const sets = () => readdirSync(join(__dirname, 'sets'));",
    ],
    ['tests/audit/support/names.ts', "import { sets } from './sets'; export const named = () => sets();"],
    ['lib/testing/sets.test.ts', "import { named } from '../../tests/audit/support/names'; named();"],
  ]);
  expect(changedCheckPlan(['tests/audit/support/sets/new.ts'], () => false, sources).unitTests).toEqual([
    './lib/testing/sets.test.ts',
  ]);
});
