// A feature's new rows in the runner's registries plan by diff, not as a runner change.
// check:changed scans lib/testing/{runner,selection,local-stack}/**/*.ts
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { changesOnlyRows, ciPlan, EVERY_DECLARATION, isRowDeclaration, REGISTRY_ROWS } from './ci-plan';
import { groupSelections, RUNNER_PILOTS } from './group-selection';

const SQL_LISTS = 'lib/testing/selection/sql-file-lists.ts';
const TEST_GROUPS = 'lib/testing/selection/test-groups.ts';
const root = resolve(import.meta.dir, '../../..');
const parse = (file: string): ts.SourceFile =>
  ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest);
const isShape = (statement: ts.Statement): boolean =>
  ts.isImportDeclaration(statement) ||
  ts.isTypeAliasDeclaration(statement) ||
  ts.isInterfaceDeclaration(statement);

test('a module of rows alone keeps a new list, a changed row and a comment inside its rows', () => {
  const file = SQL_LISTS;
  const before = `import type { Scope } from './scopes';
/** Offers. */
export const OFFER_SQL_FILES: readonly string[] = ['offers.sql'];
`;
  const grown = `${before.replace("['offers.sql']", "['offers.sql', 'offer_sending.sql']")}
/** Invoices. */
export const INVOICE_SQL_FILES: readonly string[] = ['invoices.sql'];
`;
  expect(changesOnlyRows(file, before, grown)).toBe(true);
  expect(changesOnlyRows(file, before, before.replace('/** Offers. */', '// Offers.'))).toBe(true);
  expect(changesOnlyRows(file, before, before.replace("'./scopes'", "'./other-scopes'"))).toBe(false);
  // Code that runs while the planner loads the module is logic, wherever it sits.
  const read = `${before}export const MORE: readonly string[] = await Bun.file('x.json').json();\n`;
  expect(changesOnlyRows(file, before, read)).toBe(false);
  expect(changesOnlyRows(file, before, before.replace("['offers.sql']", "['offers.sql'].map(String)"))).toBe(
    false,
  );
  expect(
    changesOnlyRows(file, before, `${before}export function offers(): string[] {\n  return [];\n}\n`),
  ).toBe(false);
});

test('a named row holds data: a computed value or a declaration that is no plain const is logic', () => {
  const file = 'lib/testing/selection/surface-groups.ts';
  const before = `const PART_GROUPS: Readonly<Record<string, readonly string[]>> = { '/kalender': ['planning'] };
`;
  expect(
    changesOnlyRows(file, before, before.replace("['planning']", "['planning', 'planning-board']")),
  ).toBe(true);
  expect(
    changesOnlyRows(
      file,
      before,
      before.replace("{ '/kalender'", "groupsOf({ '/kalender'").replace('};', '});'),
    ),
  ).toBe(false);
  // A shorthand property names data, as `path: path` does.
  const coverage = 'lib/testing/selection/unit-script-inputs.ts';
  const scripts = `const path = 'scripts/a.ts';\nexport const SCRIPTS = [{ path: path, tests: ['a.test.ts'] }];\n`;
  expect(changesOnlyRows(coverage, scripts, scripts.replace('path: path', 'path'))).toBe(true);
  const sql = SQL_LISTS;
  const lists = `export const A: readonly string[] = ['a.sql'];\n`;
  expect(changesOnlyRows(sql, lists, `${lists}export let B: readonly string[] = ['b.sql'];\n`)).toBe(false);
  expect(changesOnlyRows(sql, lists, `${lists}await using B = null;\n`)).toBe(false);
});

test('every registry row declaration names a top-level declaration, and a module of rows holds only data', () => {
  for (const [file, names] of Object.entries(REGISTRY_ROWS)) {
    const tree = parse(file);
    if (names === EVERY_DECLARATION) {
      const logic = tree.statements.filter(
        (statement) => !isRowDeclaration(statement) && !isShape(statement),
      );
      expect([file, logic.map((statement) => statement.getText(tree).slice(0, 80))]).toEqual([file, []]);
    } else {
      const declared = tree.statements.filter((statement) => isRowDeclaration(statement, names));
      expect([file, declared.length]).toEqual([file, names.length]);
    }
  }
});

// A runner module that holds only data is a registry a feature adds rows to. Unlisted, every new
// row ran the tooling sample and every fast-tier group (werk-flow/werkflow-app#863).
test('every data-only module of the runner folders is a registry of rows', () => {
  const dataOnly = (file: string): boolean => {
    const statements = parse(file).statements;
    return (
      statements.some((s) => isRowDeclaration(s)) &&
      statements.every((s) => isRowDeclaration(s) || isShape(s))
    );
  };
  const unlisted = ['lib/testing/runner', 'lib/testing/selection', 'lib/testing/local-stack']
    .flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
        .map((name) => `${folder}/${name}`),
    )
    .filter((file) => dataOnly(file) && !Object.hasOwn(REGISTRY_ROWS, file));
  expect(unlisted).toEqual([]);
});

// Until werk-flow/werkflow-planning#1233 one new SQL list selected 141 browser groups in a checkout and 20 in CI.
test('for a row-only change a checkout plans the same browser groups as CI', () => {
  const browser = (id: string, trigger: 'critical' | 'own-test' | 'release-only', files: string[]) => ({
    id,
    kind: id.startsWith('golden:') ? ('golden' as const) : ('audit' as const),
    files: files.slice(0, 1),
    scopes: ['*'],
    trigger,
    executionInputs: files,
  });
  const groups = [
    browser('golden:gg-00', 'critical', ['tests/golden/gg-00.spec.ts', TEST_GROUPS]),
    browser('audit:wave-1:a1', 'own-test', ['tests/audit/wave-1/a1.spec.ts', SQL_LISTS]),
    browser('audit:layout:work', 'release-only', ['tests/audit/layout/work.spec.ts', SQL_LISTS, TEST_GROUPS]),
    ...[...RUNNER_PILOTS].map((id) => browser(id, 'own-test', [`tests/${id}.spec.ts`])),
  ];
  const plans = (changedFiles: string[], rowChanges: string[]) => {
    const change = { groups, changedFiles, rowChanges };
    return {
      checkout: [...groupSelections({ ...change, mode: 'change', unresolvedGroupIds: [] }).keys()],
      ci: ciPlan({
        ...change,
        fullRun: undefined,
        runnerModules: [SQL_LISTS, TEST_GROUPS],
        actionJobs: {},
        dependencies: {},
        durations: { source: 'test', defaultSeconds: 60, groups: {}, componentTests: {} },
      }).browser.map((entry) => entry.id),
    };
  };
  const rows = plans([SQL_LISTS, TEST_GROUPS], [SQL_LISTS, TEST_GROUPS]);
  expect(rows.checkout.toSorted()).toEqual([...RUNNER_PILOTS].toSorted());
  expect(rows.checkout).toEqual(rows.ci);

  // Beside the rows, the change's own test still selects its group.
  const withSpec = plans(['tests/audit/wave-1/a1.spec.ts', SQL_LISTS], [SQL_LISTS]);
  expect(withSpec.checkout).toContain('audit:wave-1:a1');
  expect(withSpec.checkout).toEqual(withSpec.ci);

  // A change of the registry's logic reaches the critical journeys and every group that imports it.
  expect(plans([SQL_LISTS], []).checkout).toEqual(['golden:gg-00', 'audit:wave-1:a1', 'audit:layout:work']);
});
