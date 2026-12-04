// A feature's new rows in the runner's registries plan by diff, not as a runner change.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { changesOnlyRows, EVERY_DECLARATION, REGISTRY_ROWS } from './ci-plan';

test('a module of rows alone keeps a new list, a changed row and a comment inside its rows', () => {
  const file = 'lib/testing/selection/sql-file-lists.ts';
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
  expect(
    changesOnlyRows(file, before, `${before}export function offers(): string[] {\n  return [];\n}\n`),
  ).toBe(false);
});

test('every registry row declaration names a top-level declaration of its module', () => {
  const root = resolve(import.meta.dir, '../../..');
  for (const [file, names] of Object.entries(REGISTRY_ROWS)) {
    const source = readFileSync(join(root, file), 'utf8');
    if (names === EVERY_DECLARATION) expect(source).toMatch(/^(export )?const \w+/m);
    else for (const name of names) expect(source).toMatch(new RegExp(`^(export )?const ${name}\\b`, 'm'));
  }
});

// A runner module that holds only data is a registry a feature adds rows to. Unlisted, every new
// row ran the tooling sample and every fast-tier group (werk-flow/werkflow-app#863).
test('every data-only module of the runner folders is a registry of rows', () => {
  const root = resolve(import.meta.dir, '../../..');
  const dataOnly = (file: string): boolean => {
    const tree = ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest);
    const kinds = tree.statements.map((statement) =>
      ts.isVariableStatement(statement)
        ? 'data'
        : ts.isImportDeclaration(statement) ||
            ts.isTypeAliasDeclaration(statement) ||
            ts.isInterfaceDeclaration(statement)
          ? 'shape'
          : 'logic',
    );
    return kinds.includes('data') && !kinds.includes('logic');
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
