// Rule test: a layout sweep's spec reaches exactly the dialog opener modules that hold the openers of its dialogs.
// check:changed scans {app,components,hooks,lib,tests,scripts,supabase,public,eslint-rules}/** packages/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
import { expect, test } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sourceImportGraph, UNKNOWN_IMPORT_DEPENDENCY } from '../evidence/group-evidence';
import { testExecutionClosure } from '../evidence/group-qualification';
import { SURFACE_GROUPS, surfaceTests } from '../selection/surface-groups';

const ROOT = resolve(import.meta.dir, '../../..');
const OPENERS = 'tests/audit/support/dialog-openers';
const specOf = (group: string): string => `tests/audit/layout/surfaces-${group}.spec.ts`;

const FILES = [
  'app',
  'components',
  'hooks',
  'lib',
  'tests',
  'scripts',
  'supabase',
  'public',
  'eslint-rules',
].flatMap((directory) =>
  [...new Glob('**/*').scanSync({ cwd: join(ROOT, directory), onlyFiles: true })].map(
    (file) => `${directory}/${file.replaceAll('\\', '/')}`,
  ),
);
const SPECS = SURFACE_GROUPS.map(specOf);
const GRAPH = sourceImportGraph(ROOT, FILES, SPECS);
const MODULES = FILES.filter((file) => file.startsWith(`${OPENERS}/`) && file.endsWith('.ts'));
const SOURCES = new Map(MODULES.map((file) => [file, readFileSync(join(ROOT, file), 'utf8')]));

/** The opener module that holds an opener, by its `'<id>': ` key. */
function moduleOf(opener: string): string | undefined {
  return MODULES.find((file) => SOURCES.get(file)?.includes(`  '${opener}': `));
}

// Every sweep imported every opener module through one map until werk-flow/werkflow-app#863: a
// changed opener or seed helper of one area ran all 21 sweeps in the merge queue.
test('a layout sweep reaches only the opener modules of its own dialogs', () => {
  for (const group of SURFACE_GROUPS) {
    const spec = specOf(group);
    const reached = testExecutionClosure(GRAPH, FILES, [spec]);
    for (const file of [spec, ...reached])
      expect(
        GRAPH.get(file)?.includes(UNKNOWN_IMPORT_DEPENDENCY),
        `${file} imports an unresolved module`,
      ).toBe(false);
    const needed = new Set<string>();
    for (const dialog of surfaceTests(group).flatMap((piece) => piece.dialogs)) {
      const holder = moduleOf(dialog.opener);
      expect(holder, `a module under ${OPENERS}/ holds ${dialog.opener}`).toBeDefined();
      if (holder) needed.add(holder);
    }
    expect(
      [...reached].filter((file) => file.startsWith(`${OPENERS}/`)).toSorted(),
      `${spec} imports the opener modules of its dialogs, and no other`,
    ).toEqual([...needed].toSorted());
  }
});
