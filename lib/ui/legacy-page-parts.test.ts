// Rule test: until every page uses the shared patterns, legacy callers can only leave.
// check:changed scans {app,components}/**/*.{ts,tsx} lib/ui/legacy-page-parts.json
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import ts from 'typescript';
import { readProductSources } from './dialog-discovery';
import baseline from './legacy-page-parts.json';

const parts = new Set(['PageHeader', 'Tabs', 'TabsList', 'TabsTrigger', 'TabStripSkeleton']);

/** Loading screens follow their page under the geometry audit. Move both when retiring the old variants. */
function legacyParts(files: ReadonlyMap<string, string>) {
  const counts: Record<string, number> = {};
  for (const [file, text] of files) {
    if (
      file.startsWith('components/loading-states/') ||
      !file.endsWith('.tsx') ||
      file === 'components/shared/list-page.tsx' ||
      file === 'components/shared/chat-page.tsx' ||
      file === 'components/shared/record-page.tsx' ||
      file === 'components/shared/form-layout.tsx' ||
      file === 'components/ui/page-tabs.tsx' ||
      !/PageHeader|Tabs|TabStripSkeleton/.test(text)
    )
      continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const aliases = new Map<string, string>();
    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node)) continue;
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const entry of bindings.elements)
          aliases.set(entry.name.text, entry.propertyName?.text ?? entry.name.text);
      }
    }
    function visit(node: ts.Node): void {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName;
        const name = ts.isPropertyAccessExpression(tag) ? tag.name.text : tag.getText();
        const part = aliases.get(name) ?? name;
        if (parts.has(part)) {
          const key = `${file}#${part}`;
          counts[key] = (counts[key] ?? 0) + 1;
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return counts;
}

test('only existing screens can compose the old header and tab primitives directly', () => {
  expect(legacyParts(readProductSources(resolve(import.meta.dir, '../..')))).toEqual(baseline);
});

test('aliases and another instance of a legacy part count too', () => {
  const text = `import {Tabs as Switch} from '@/components/ui/tabs';
    const page=<><PageHeader/><Switch/><Switch/><T.TabsList/><PageTabs/></>;`;
  expect(
    legacyParts(
      new Map([
        ['app/page.tsx', text],
        ['components/loading-states/example.tsx', text],
      ]),
    ),
  ).toEqual({
    'app/page.tsx#PageHeader': 1,
    'app/page.tsx#Tabs': 2,
    'app/page.tsx#TabsList': 1,
  });
});
