// Rule test: a unit test that scans repository files declares its inputs, as the selector cannot infer them.
// check:changed scans lib/conventions/**/*.{ts,tsx,mjs} lib/{field-sync,inventory,ai,jobs}/**/*.{ts,tsx} packages/contracts/**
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

test('a tracked unit test deleted before it is staged is not read', () => {
  const read = (file: string): string => {
    if (file === 'lib/a/gone.test.ts') throw new Error(`ENOENT: ${file}`);
    return 'source';
  };
  const sources = testSelectionSourcesOf(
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
  const sources = testSelectionSourcesOf([removed, kept], isFile, (file) =>
    readFileSync(join(root, file), 'utf8'),
  );
  expect([...sources.keys()]).toEqual([kept]);
  expect(changedCheckPlan([removed, kept], isFile, sources)).toEqual({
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

test('a change without sources runs no unit test', () => {
  expect(changedCheckPlan(['docs/README.md'], () => true)).toEqual({
    formatted: [],
    linted: [],
    unitTests: [],
  });
});

const repositoryRoot = resolve(import.meta.dir, '../../..');
const conventionSources = testSelectionSourcesOf(
  [...new Bun.Glob('lib/conventions/**/*.{ts,tsx,mjs}').scanSync({ cwd: repositoryRoot })],
  (file) => isChangedCheckFile(repositoryRoot, file),
  (file) => readFileSync(resolve(repositoryRoot, file), 'utf8'),
);

test('a change to Leistungspakete selects the scanners that check its action failures and markers', () => {
  const plan = changedCheckPlan(
    ['components/angebote/leistungspakete/leistungspakete-content.tsx'],
    () => true,
    conventionSources,
  );
  expect(plan.unitTests).toEqual(
    expect.arrayContaining([
      './lib/conventions/action-failure-shape.test.ts',
      './lib/conventions/unconfirmed-marker.test.ts',
    ]),
  );
  expect(plan.unitTests).not.toContain('./lib/conventions/route-loading.test.ts');
});

test('a changed order reader selects the duplicate-helper scanner', () => {
  const plan = changedCheckPlan(['lib/orders/reads.ts'], () => true, conventionSources);
  expect(plan.unitTests).toContain('./lib/conventions/duplicate-helpers.test.ts');
  expect(plan.unitTests).not.toContain('./lib/conventions/unconfirmed-marker.test.ts');
});

test('a convention test inherits the inputs of its scanner helper', () => {
  const plan = changedCheckPlan(
    ['components/angebote/offer-header-dialog.tsx'],
    () => true,
    conventionSources,
  );
  expect(plan.unitTests).toContain('./lib/conventions/server-action-feedback.test.ts');
  expect(plan.unitTests).toContain('./lib/conventions/server-action-first-frame.test.ts');
});

test.each([
  "readdirSync('supabase/tests')",
  "const files = new Bun.Glob('*.sql'); for await (const file of files.scan('supabase/tests')) {}",
])('a directory walker needs an input glob and runs only on matching inputs (%s)', (source) => {
  const scanner = 'lib/conventions/custom-scanner.test.ts';
  const sources = new Map<string, string>([[scanner, source]]);
  const select = (file: string): string[] => changedCheckPlan([file], () => false, sources).unitTests;
  expect(() => select('supabase/tests/orders.sql')).toThrow('Declare its inputs');
  sources.set(
    scanner,
    `// check:changed scans supabase/tests/*.sql
${source}`,
  );
  expect(select('supabase/tests/orders.sql')).toEqual([`./${scanner}`]);
  expect(select('app/page.tsx')).toEqual([]);
});

test('a unit test outside lib/conventions that walks the repository needs an input glob', () => {
  // #912: a Server Action without a boundary fixture passed check:changed, as nothing selected the
  // boundary coverage test that walks the product folders.
  const walker = 'lib/security/boundary-coverage.test.ts';
  const walk = `const repositoryRoot = resolve(import.meta.dir, '../..');
for (const entry of readdirSync(resolve(repositoryRoot, 'lib'), { withFileTypes: true })) {}`;
  const sources = new Map([[walker, walk]]);
  const select = (file: string): string[] => changedCheckPlan([file], () => false, sources).unitTests;
  expect(() => select('lib/inventory/actions.ts')).toThrow('Declare its inputs');
  sources.set(walker, `// check:changed scans lib/**/*.ts\n${walk}`);
  expect(select('lib/inventory/actions.ts')).toEqual([`./${walker}`]);
  expect(select('docs/README.md')).toEqual([]);
});

test('a unit test that walks the repository through a lib helper needs an input glob', () => {
  const sources = new Map([
    [
      'lib/orders/walk.ts',
      "import { readdirSync } from 'node:fs'; export function files() { return readdirSync('app'); }",
    ],
    [
      'lib/orders/list.ts',
      "import { readdirSync } from 'node:fs'; export function list(root) { return readdirSync(root); }",
    ],
  ]);
  const select = (test: string, source: string): string[] => {
    sources.set(test, source);
    return changedCheckPlan(['lib/orders/reads.ts'], () => false, sources).unitTests;
  };
  expect(() => select('lib/orders/files.test.ts', "import { files } from './walk'; files();")).toThrow(
    'lib/orders/files.test.ts walks repository files',
  );
  sources.delete('lib/orders/files.test.ts');
  expect(() =>
    select(
      'lib/orders/list.test.ts',
      "import { list } from './list'; list(resolve(import.meta.dir, '../..'));",
    ),
  ).toThrow('lib/orders/list.test.ts walks repository files');
  expect(
    select('lib/orders/list.test.ts', "import { list } from './list'; list(temporaryDirectory('x'));"),
  ).toEqual([]);
});

test('a test inherits the declaration of a helper it reaches through other modules', () => {
  const sources = new Map([
    [
      'lib/orders/helper.ts',
      "// check:changed scans app/**\nexport function routes() { return readdirSync('app'); }",
    ],
    ['lib/orders/middle.ts', "export { routes } from './helper';"],
    ['lib/orders/routes.test.ts', "import { routes } from './middle'; routes();"],
  ]);
  const select = (file: string): string[] => changedCheckPlan([file], () => false, sources).unitTests;
  expect(select('app/x/page.tsx')).toEqual(['./lib/orders/routes.test.ts']);
  expect(select('components/x.tsx')).toEqual([]);
});

test('a module in an import cycle lists what its cycle lists, whichever test reads it first', () => {
  const sources = new Map([
    ['lib/orders/0.test.ts', "import { inside } from './first'; inside(mkdtempSync('x'));"],
    [
      'lib/orders/first.ts',
      "import { b } from './second'; export function a() { return readdirSync('app'); } export function inside(folder) { return readdirSync(folder); }",
    ],
    ['lib/orders/second.ts', "import { a } from './first'; export function b() { return a(); }"],
    ['lib/orders/a.test.ts', "import { b } from './second'; b();"],
  ]);
  expect(() => changedCheckPlan(['lib/orders/x.ts'], () => false, sources)).toThrow(
    'lib/orders/a.test.ts walks repository files',
  );
});

test.each([
  [
    'the functions',
    "import { b, f } from './second'; export function a() { return readdirSync('app'); } export function c() { return b(); } export function e() { return f(); }",
    "import { a, c } from './first'; export function b() { return a(); } export function f() { return c(); }",
    "import { e } from './first'; e();",
  ],
  [
    'the arguments',
    "import { g, n } from './second'; export function inside(folder) { return readdirSync(folder); } export function h(folder) { return g(folder); } export function m(folder) { return n(folder); }",
    "import { inside, h } from './first'; export function g(folder) { return inside(folder); } export function n(folder) { return h(folder); }",
    "import { m } from './first'; m('app');",
  ],
])('a module rereads its import cycle until %s it lists stop growing', (_, first, second, test) => {
  const sources = new Map([
    ['lib/orders/0.test.ts', "import { first } from './first'; first;"],
    ['lib/orders/first.ts', first],
    ['lib/orders/second.ts', second],
    ['lib/orders/z.test.ts', test],
  ]);
  expect(() => changedCheckPlan(['lib/orders/x.ts'], () => false, sources)).toThrow(
    'lib/orders/z.test.ts walks repository files',
  );
});

test('a cycle inside an import cycle settles only when no module in it grows', () => {
  // b8 lists the repository through a chain b8 → c7 → b7 → … → b1 between two modules, which a
  // single read of b follows one step at a time.
  const steps = [1, 2, 3, 4, 5, 6, 7];
  const sources = new Map([
    ['lib/orders/t.test.ts', "import { a } from './a'; a();"],
    [
      'lib/orders/a.ts',
      "import { m } from './m'; export function a0() {} export function a() { return m(); }",
    ],
    ['lib/orders/m.ts', "import { b8 } from './b'; export function m() { return b8(); }"],
    [
      'lib/orders/b.ts',
      [
        `import { a0 } from './a'; import { ${steps.map((step) => `c${step}`).join(', ')} } from './c';`,
        "export function b1() { return readdirSync('app'); }",
        ...steps.map((step) => `export function b${step + 1}() { return c${step}(); }`),
      ].join('\n'),
    ],
    [
      'lib/orders/c.ts',
      [
        `import { ${steps.map((step) => `b${step}`).join(', ')} } from './b';`,
        ...steps.map((step) => `export function c${step}() { return b${step}(); }`),
      ].join('\n'),
    ],
  ]);
  expect(() => changedCheckPlan(['lib/orders/x.ts'], () => false, sources)).toThrow(
    'lib/orders/t.test.ts walks repository files',
  );
});

test.each([
  ['a dynamic import', "const { routes } = await import('./helper'); routes();"],
  ['an import of a .tsx module', "import { routes } from './helper'; routes();"],
])('a unit test that walks the repository through %s needs an input glob', (_, test) => {
  const sources = new Map([
    ['lib/orders/helper.tsx', "export function routes() { return readdirSync('app'); }"],
    ['lib/orders/routes.test.ts', test],
  ]);
  expect(() => changedCheckPlan(['lib/x.ts'], () => false, sources)).toThrow(
    'lib/orders/routes.test.ts walks',
  );
});

test('a test inherits the declaration of a helper it requires', () => {
  const sources = new Map([
    ['lib/orders/helper.ts', '// check:changed scans app/**\nexport const routes = [];'],
    ['lib/orders/routes.test.ts', "const { routes } = require('./helper'); routes.length;"],
  ]);
  expect(changedCheckPlan(['app/x/page.tsx'], () => false, sources).unitTests).toEqual([
    './lib/orders/routes.test.ts',
  ]);
});

test('a unit test that walks the repository through a helper outside lib needs an input glob', () => {
  const sources = new Map([
    [
      'tests/audit/support/sets.ts',
      "export function sets() { return readdirSync(join(__dirname, 'sets')); }",
    ],
    ['lib/testing/sets.test.ts', "import { sets } from '../../tests/audit/support/sets'; sets();"],
  ]);
  expect(() => changedCheckPlan(['lib/x.ts'], () => false, sources)).toThrow(
    'lib/testing/sets.test.ts walks',
  );
});

test('a glob created in a scanner helper declares the inputs its importing test inherits', () => {
  const scanner = 'lib/conventions/custom-scanner.test.ts';
  const helper = 'lib/conventions/order-files.ts';
  const constructor = "import { Glob as FileGlob } from 'bun'; export const files = new FileGlob('*.ts');";
  const sources = new Map<string, string>([
    [scanner, "import { files } from './order-files'; for await (const file of files.scan('lib/orders')) {}"],
    [helper, constructor],
  ]);
  const select = (): string[] => changedCheckPlan(['lib/orders/reads.ts'], () => false, sources).unitTests;
  expect(select).toThrow('Declare its inputs');
  sources.set(helper, `// check:changed scans lib/orders/*.ts\n${constructor}`);
  expect(select()).toEqual([`./${scanner}`]);
});

test.each([
  "import * as bun from 'bun'; export const files = new bun.Glob('*.ts');",
  "import bun from 'bun'; export const files = new bun.Glob('*.ts');",
])('a glob built through a namespace or default import of bun needs an input glob (%s)', (source) => {
  const scanner = 'lib/conventions/custom-scanner.test.ts';
  const sources = new Map([[scanner, source]]);
  expect(() => changedCheckPlan(['lib/orders/reads.ts'], () => false, sources)).toThrow('Declare its inputs');
});

test('the scanner guard allows a lexical scan, a glob used for a single match and a value named glob', () => {
  const scanner = 'lib/conventions/lexer.test.ts';
  const sources = new Map([
    [
      scanner,
      "// Unlike Bun.Glob, this only reads text.\nconst scanner = ts.createScanner(version); scanner.scan();\nnew Bun.Glob('*.sql').match(file);\nconst grep = (glob) => search({ glob });",
    ],
  ]);
  expect(changedCheckPlan(['supabase/tests/orders.sql'], () => false, sources).unitTests).toEqual([]);
});

test('a change to the assertion ratchet selects the test of its recorded counts', () => {
  const plan = changedCheckPlan(['eslint-rules/type-assertion-ratchet.json'], () => true, conventionSources);
  expect(plan.unitTests).toContain('./lib/conventions/type-assertions.test.ts');
});

test('the product walker does not select its scanners for generated and harness files', () => {
  const plan = changedCheckPlan(
    [
      'packages/database-types/database.types.ts',
      'lib/testing/runner/changed-check.ts',
      'lib/orders/reads.test.ts',
    ],
    () => false,
    conventionSources,
  );
  expect(plan.unitTests).not.toContain('./lib/conventions/duplicate-helpers.test.ts');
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
    changedCheckPlan(changed, () => false, sources, graph).unitTests;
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
  expect(changedCheckPlan(['packages/contracts/src/zod.ts'], () => false, sources, graph).unitTests).toEqual([
    './lib/a/conditional.test.ts',
  ]);
});
