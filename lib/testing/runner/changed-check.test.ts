// Rule test: a unit test that scans repository files declares its inputs, as the selector cannot infer them.
// check:changed scans **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs} packages/contracts/**
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import {
  changedCheckBaseBranch,
  changedCheckBaseCommit,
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
  expect(selected('app/(app)/angebote/(page)/page.tsx')).toEqual([`./${cacheTest}`, `./${copyTest}`]);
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

test('a change to a ratchet the lint config reads selects every lint probe, through the probe linter', () => {
  const sources = testSelectionSourcesOf(
    ['eslint-rules/probe-linter.mjs', 'lib/ui/styling-lint.test.mjs'],
    (file) => isChangedCheckFile(repositoryRoot, file),
    (file) => readFileSync(resolve(repositoryRoot, file), 'utf8'),
  );
  expect(
    changedCheckPlan(['eslint-rules/visible-page-lookup-ratchet.json'], () => true, sources).unitTests,
  ).toContain('./lib/ui/styling-lint.test.mjs');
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

test('a changed package module selects its adjacent package test', () => {
  const testFile = 'packages/domain/src/berlin.test.ts';
  const plan = changedCheckPlan(['packages/domain/src/berlin.ts'], (file) => file === testFile);
  expect(plan.unitTests).toContain(`./${testFile}`);
});

test('check:changed compares with --base, else the open pull request base, else main', () => {
  const noPullRequest = (): null => null;
  const unread = (): never => {
    throw new Error('A named base needs no pull request lookup.');
  };
  expect(changedCheckBaseBranch([], noPullRequest)).toEqual({ branch: 'main', source: 'default' });
  expect(changedCheckBaseBranch([], () => 'e17/new-design')).toEqual({
    branch: 'e17/new-design',
    source: 'pull request',
  });
  for (const argv of [['--base', 'e17/new-design'], ['--base=origin/e17/new-design']])
    expect(changedCheckBaseBranch(argv, unread)).toEqual({ branch: 'e17/new-design', source: 'argument' });
  for (const argv of [['--base'], ['--base='], ['--base', 'a', 'b'], ['e17/new-design']])
    expect(() => changedCheckBaseBranch(argv, noPullRequest)).toThrow('Usage: bun run check:changed');
});

test('check:changed diffs from the fetched tip of its base branch and refuses a HEAD that lacks it', () => {
  const origin = temporaryDirectory('changed-check-origin-');
  const root = temporaryDirectory('changed-check-base-');
  const gitIn =
    (cwd: string) =>
    (...args: string[]): string =>
      execFileSync(
        'git',
        ['-c', 'user.name=CI', '-c', 'user.email=ci@example.invalid', '-c', 'commit.gpgsign=false', ...args],
        { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ).trim();
  const commitIn = (cwd: string, file: string): string => {
    const git = gitIn(cwd);
    writeFileSync(join(cwd, file), file);
    git('add', file);
    git('commit', '--quiet', '--no-verify', '--message', file);
    return git('rev-parse', 'HEAD');
  };
  gitIn(origin)('init', '--quiet', '--initial-branch=e17/new-design');
  const epic = commitIn(origin, 'epic.txt');
  const git = gitIn(root);
  git('clone', '--quiet', origin, '.');
  git('switch', '--quiet', '--create', 'work');
  commitIn(root, 'work.txt');
  expect(changedCheckBaseCommit(root, 'e17/new-design')).toBe(epic);
  // The epic moved on, so CI checks the work merged with a tip the work lacks; the check fetches it.
  const moved = commitIn(origin, 'moved.txt');
  expect(() => changedCheckBaseCommit(root, 'e17/new-design')).toThrow(
    `HEAD lacks the tip of origin/e17/new-design (${moved.slice(0, 12)})`,
  );
  git('merge', '--quiet', '--no-edit', 'origin/e17/new-design');
  expect(changedCheckBaseCommit(root, 'e17/new-design')).toBe(moved);
  // A clone that tracks only main still reads the base's current tip.
  git('config', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main');
  const narrowed = commitIn(origin, 'narrowed.txt');
  expect(() => changedCheckBaseCommit(root, 'e17/new-design')).toThrow(
    `HEAD lacks the tip of origin/e17/new-design (${narrowed.slice(0, 12)})`,
  );
  git('merge', '--quiet', '--no-edit', 'origin/e17/new-design');
  // Unreachable, the last fetched tip may be one HEAD already holds: the check refuses instead.
  commitIn(origin, 'unseen.txt');
  git('remote', 'set-url', 'origin', join(root, 'missing'));
  expect(() => changedCheckBaseCommit(root, 'e17/new-design')).toThrow(
    'git fetch origin e17/new-design failed',
  );
  git('remote', 'set-url', 'origin', origin);
  expect(() => changedCheckBaseCommit(root, 'e18/unknown')).toThrow('git fetch origin e18/unknown failed');
});
