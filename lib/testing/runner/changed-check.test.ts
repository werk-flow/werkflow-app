// Rule test: a unit test that scans repository files declares its inputs, as the selector cannot infer them.
// check:changed scans lib/testing/ci-workflow.ts lib/testing/ci/*.ts
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { changedCheckPlan, isChangedCheckFile, testSelectionSourcesOf } from './changed-check';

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

test('a change to the dependency inputs audits them, also a file no formatter reads', () => {
  const audits = (file: string): boolean => changedCheckPlan([file], () => true).auditsDependencies;
  for (const file of ['package.json', 'bun.lock', 'bunfig.toml', '.npmrc'])
    expect(audits(file), file).toBe(true);
  expect(audits('app/layout.tsx')).toBe(false);
});

const repositoryRoot = resolve(import.meta.dir, '../../..');

test('a declared scan runs only on the inputs its globs match', () => {
  const scanner = 'lib/conventions/custom-scanner.test.ts';
  const sources = new Map([
    [scanner, "// check:changed scans supabase/tests/*.sql\nreaddirSync('supabase/tests');"],
  ]);
  const select = (file: string): string[] => changedCheckPlan([file], () => false, sources).unitTests;
  expect(select('supabase/tests/orders.sql')).toEqual([`./${scanner}`]);
  expect(select('app/page.tsx')).toEqual([]);
});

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

test('a glob created in a scanner helper declares the inputs its importing test inherits', () => {
  const scanner = 'lib/conventions/custom-scanner.test.ts';
  const sources = new Map<string, string>([
    [scanner, "import { files } from './order-files'; for await (const file of files.scan('lib/orders')) {}"],
    [
      'lib/conventions/order-files.ts',
      "// check:changed scans lib/orders/*.ts\nimport { Glob } from 'bun'; export const files = new Glob('*.ts');",
    ],
  ]);
  expect(changedCheckPlan(['lib/orders/reads.ts'], () => false, sources).unitTests).toEqual([`./${scanner}`]);
});

test('a change to ci.yml or the job script selects the test that reads both, through its helper and itself', () => {
  const sources = testSelectionSourcesOf(
    ['lib/testing/ci-workflow.ts', ...new Bun.Glob('lib/testing/ci/*.ts').scanSync({ cwd: repositoryRoot })],
    (file) => isChangedCheckFile(repositoryRoot, file),
    (file) => readFileSync(resolve(repositoryRoot, file), 'utf8'),
  );
  for (const changed of ['.github/workflows/ci.yml', 'scripts/ci/job.ts'])
    expect(changedCheckPlan([changed], () => true, sources).unitTests).toContain(
      './lib/testing/ci/dag.test.ts',
    );
});
