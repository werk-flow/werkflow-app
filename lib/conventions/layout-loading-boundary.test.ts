// Rule test: no layout awaits a read above a route's loading.tsx (AGENTS.md virtue 2: every action
// answers in its first frame; werk-flow/werkflow-planning#912). A segment's `loading.tsx` wraps its
// page and every segment below it, but not its own layout or any layout above. A layout that awaits
// a read, or renders an async component outside a `<Suspense>`, holds the navigation on the page it
// leaves until the read answers: Zeiterfassung's layout awaited its access read, and the page
// painted nothing for 0.4 to 0.9 s after a sidebar click. A read a layout needs goes into an async
// component inside a `<Suspense>` whose fallback draws the same frame.
//
// The scan starts at each layout with a loading.tsx in its folder or below, follows the components
// it renders (in its own module, or imported from a product module) outside every `<Suspense>`, and
// reports each async one. It stops at a `'use client'` module, whose components cannot be async,
// and at a package. It does not follow `use(promise)`.
// check:changed scans app/**/{layout,loading}.tsx {components,hooks,lib,packages}/**/*.{ts,tsx}
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { namedBindings, repositorySources, resolveProductModule, type SourceHost } from './module-imports';
import { listProductSources, parseProductSource } from './product-sources';

type Component = { file: string; name: string; node: ts.FunctionLikeDeclaration };

const isLayout = (file: string): boolean => /^app\/(.+\/)?layout\.tsx$/.test(file);
const folderOf = (file: string): string => file.slice(0, file.lastIndexOf('/') + 1);

/** The layouts with a loading.tsx in their own folder or below it. */
function layoutsAboveLoading(files: readonly string[]): string[] {
  const loadingFolders = files
    .filter((file) => /^app\/(.+\/)?loading\.tsx$/.test(file))
    .map((file) => folderOf(file));
  return files
    .filter(isLayout)
    .filter((layout) => loadingFolders.some((folder) => folder.startsWith(folderOf(layout))));
}

const isClientModule = (source: ts.SourceFile): boolean =>
  source.statements.some(
    (statement) =>
      ts.isExpressionStatement(statement) &&
      ts.isStringLiteral(statement.expression) &&
      statement.expression.text === 'use client',
  );

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);

/** The function a top-level declaration named `name` holds: a function declaration or a `const` function. */
function localFunction(source: ts.SourceFile, name: string): ts.FunctionLikeDeclaration | null {
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name && statement.body)
      return statement;
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const initializer = declaration.initializer;
      if (
        ts.isIdentifier(declaration.name) &&
        declaration.name.text === name &&
        initializer &&
        (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
      )
        return initializer;
    }
  }
  return null;
}

/**
 * The component `name` (or `default`) that `file` exports: declared there as a function or a
 * `const` function, or passed on from an import or a re-export. Null for a client module, a
 * package or anything that is no function.
 */
function exportedComponent(file: string, name: string, host: SourceHost, depth = 0): Component | null {
  const text = host(file);
  if (text === null || depth > 8) return null;
  const source = parseProductSource(file, text);
  if (isClientModule(source)) return null;
  for (const statement of source.statements) {
    if (name === 'default' && ts.isFunctionDeclaration(statement) && statement.body) {
      if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword))
        return { file, name: statement.name?.text ?? 'default', node: statement };
    }
    if (name === 'default' && ts.isExportAssignment(statement) && !statement.isExportEquals) {
      const expression = statement.expression;
      if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression))
        return { file, name: 'default', node: expression };
      return ts.isIdentifier(expression) ? componentOf(source, expression.text, host, depth + 1) : null;
    }
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) continue;
    const binding = namedBindings(statement).find((candidate) => candidate.local === name);
    if (!binding) continue;
    if (!statement.moduleSpecifier) return componentOf(source, binding.exported, host, depth + 1);
    if (!ts.isStringLiteral(statement.moduleSpecifier)) return null;
    const target = resolveProductModule(file, statement.moduleSpecifier.text, host);
    return target === null ? null : exportedComponent(target, binding.exported, host, depth + 1);
  }
  if (name === 'default') return null;
  const node = localFunction(source, name);
  if (node) return { file, name, node };
  // `export * from` passes on every named export; the depth bound ends an export cycle.
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || statement.exportClause || statement.isTypeOnly) continue;
    if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const target = resolveProductModule(file, statement.moduleSpecifier.text, host);
    const found = target === null ? null : exportedComponent(target, name, host, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * The component a name in `source` stands for, declared there or imported from a product module.
 * `Parts.Tabs` names `Tabs` of the module imported as `* as Parts`.
 */
function componentOf(source: ts.SourceFile, tag: string, host: SourceHost, depth = 0): Component | null {
  const [namespace, member] = tag.split('.');
  if (namespace !== undefined && member !== undefined) {
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamespaceImport(bindings) || bindings.name.text !== namespace) continue;
      const target = resolveProductModule(source.fileName, statement.moduleSpecifier.text, host);
      return target === null ? null : exportedComponent(target, member, host, depth + 1);
    }
    return null;
  }
  const local = localFunction(source, tag);
  if (local) return { file: source.fileName, name: tag, node: local };
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const imported =
      clause.name?.text === tag
        ? 'default'
        : namedBindings(statement).find((binding) => binding.local === tag)?.exported;
    if (imported === undefined) continue;
    const target = resolveProductModule(source.fileName, statement.moduleSpecifier.text, host);
    return target === null ? null : exportedComponent(target, imported, host, depth + 1);
  }
  return null;
}

const isSuspense = (tag: ts.JsxTagNameExpression): boolean =>
  (ts.isIdentifier(tag) && tag.text === 'Suspense') ||
  (ts.isPropertyAccessExpression(tag) && tag.name.text === 'Suspense');

/** The JSX tags a component renders outside every `<Suspense>`, with a Suspense's fallback included. */
function tagsOutsideSuspense(node: ts.Node): string[] {
  const tags: string[] = [];
  const visit = (current: ts.Node): void => {
    const opening = ts.isJsxElement(current)
      ? current.openingElement
      : ts.isJsxSelfClosingElement(current)
        ? current
        : null;
    if (opening && isSuspense(opening.tagName)) {
      // The fallback renders outside the boundary it belongs to; the children render inside it.
      for (const attribute of opening.attributes.properties) visit(attribute);
      return;
    }
    const tag = opening?.tagName;
    if (tag && ts.isIdentifier(tag) && /^[A-Z]/.test(tag.text)) tags.push(tag.text);
    if (tag && ts.isPropertyAccessExpression(tag) && ts.isIdentifier(tag.expression))
      tags.push(`${tag.expression.text}.${tag.name.text}`);
    ts.forEachChild(current, visit);
  };
  visit(node);
  return tags;
}

const lineOf = (component: Component, source: ts.SourceFile): number =>
  source.getLineAndCharacterOfPosition(component.node.getStart(source)).line + 1;

/** Every async component the layout renders outside a `<Suspense>`, the layout itself included. */
function blockingComponents(layout: string, host: SourceHost): string[] {
  const root = exportedComponent(layout, 'default', host);
  if (!root) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  const queue: Component[] = [root];
  for (let component = queue.shift(); component !== undefined; component = queue.shift()) {
    const key = `${component.file}#${component.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const source = component.node.getSourceFile();
    if (hasModifier(component.node, ts.SyntaxKind.AsyncKeyword)) {
      found.push(`${layout}: ${component.name} (${component.file}:${lineOf(component, source)}) is async`);
      continue;
    }
    if (!component.node.body) continue;
    for (const tag of tagsOutsideSuspense(component.node.body)) {
      const next = componentOf(source, tag, host);
      if (next) queue.push(next);
    }
  }
  return found;
}

describe('no layout awaits a read above a loading.tsx', () => {
  test('every layout above a loading.tsx renders its async components inside a Suspense', () => {
    const layouts = layoutsAboveLoading(listProductSources(['app']));
    expect(layouts).toContain('app/(app)/layout.tsx');
    expect(layouts.flatMap((layout) => blockingComponents(layout, repositorySources))).toEqual([]);
  });

  const files: Record<string, string> = {
    'app/a/layout.tsx':
      'export default async function ALayout({ children }) { await read(); return children; }',
    'app/b/layout.tsx': [
      "import { Suspense } from 'react';",
      'async function Guard({ children }) { await read(); return children; }',
      'export default function BLayout({ children }) {',
      '  return <Suspense fallback={<p />}><Guard>{children}</Guard></Suspense>;',
      '}',
    ].join('\n'),
    'app/c/layout.tsx': [
      "import { Header } from '@/components/header';",
      'export default function CLayout({ children }) { return <main><Header nav={<p />} />{children}</main>; }',
    ].join('\n'),
    'components/header.tsx': "export { Header } from './header-impl';",
    'components/header-impl.tsx': [
      "import Tabs from './tabs';",
      'export function Header({ nav }) { return <header>{nav}<Tabs /></header>; }',
    ].join('\n'),
    'components/tabs.tsx': 'const Tabs = async () => { await read(); return null; };\nexport default Tabs;',
    'app/d/layout.tsx': [
      "import { ClientTabs } from '@/components/client-tabs';",
      "import { Suspense } from 'react';",
      'async function Slow() { await read(); return null; }',
      'function DLayout({ children }) {',
      '  return <><ClientTabs /><Suspense fallback={<Slow />}>{children}</Suspense></>;',
      '}',
      'export default DLayout;',
    ].join('\n'),
    'components/client-tabs.tsx': "'use client';\nexport async function ClientTabs() { return null; }",
    'app/e/layout.tsx': 'export default async ({ children }) => { await read(); return children; };',
    'app/f/layout.tsx': "import Shared from '@/components/shared-layout';\nexport default Shared;",
    'app/g/layout.tsx': "export { default } from '@/components/shared-layout';",
    'app/h/layout.tsx': "export { SharedLayout as default } from '@/components/shared-layout';",
    'app/i/layout.tsx': [
      "import * as Parts from '@/components/parts';",
      'export default function ILayout({ children }) { return <main><Parts.Tabs />{children}</main>; }',
    ].join('\n'),
    'app/j/layout.tsx': [
      "import { Tabs } from '@/components/parts';",
      'export default function JLayout({ children }) { return <main><Tabs />{children}</main>; }',
    ].join('\n'),
    'components/parts/index.ts': "export * from './other';\nexport * from './slow-tabs';",
    'components/parts/other.tsx': "export * from './index';\nexport function Other() { return null; }",
    'components/parts/slow-tabs.tsx': 'export async function Tabs() { await read(); return null; }',
    'components/shared-layout.tsx': [
      'export async function SharedLayout({ children }) { await read(); return children; }',
      'export default SharedLayout;',
    ].join('\n'),
  };
  const host: SourceHost = (file) => files[file] ?? null;

  test('probes: an async layout, an async component imported through a re-export and an async fallback are reported', () => {
    expect(blockingComponents('app/a/layout.tsx', host)).toEqual([
      'app/a/layout.tsx: ALayout (app/a/layout.tsx:1) is async',
    ]);
    expect(blockingComponents('app/c/layout.tsx', host)).toEqual([
      'app/c/layout.tsx: Tabs (components/tabs.tsx:1) is async',
    ]);
    expect(blockingComponents('app/d/layout.tsx', host)).toEqual([
      'app/d/layout.tsx: Slow (app/d/layout.tsx:3) is async',
    ]);
  });

  test('probes: an async default arrow, and a default imported, re-exported or renamed, are reported', () => {
    expect(blockingComponents('app/e/layout.tsx', host)).toEqual([
      'app/e/layout.tsx: default (app/e/layout.tsx:1) is async',
    ]);
    for (const layout of ['app/f/layout.tsx', 'app/g/layout.tsx', 'app/h/layout.tsx'])
      expect(blockingComponents(layout, host)).toEqual([
        `${layout}: SharedLayout (components/shared-layout.tsx:1) is async`,
      ]);
  });

  test('probes: a component through a namespace import or an `export *` barrel, cycles included, is reported', () => {
    expect(blockingComponents('app/i/layout.tsx', host)).toEqual([
      'app/i/layout.tsx: Tabs (components/parts/slow-tabs.tsx:1) is async',
    ]);
    expect(blockingComponents('app/j/layout.tsx', host)).toEqual([
      'app/j/layout.tsx: Tabs (components/parts/slow-tabs.tsx:1) is async',
    ]);
  });

  test('probes: an async component inside a Suspense, and a client module, are not reported', () => {
    expect(blockingComponents('app/b/layout.tsx', host)).toEqual([]);
  });

  test('probes: only layouts with a loading.tsx in their folder or below count', () => {
    expect(
      layoutsAboveLoading([
        'app/layout.tsx',
        'app/(app)/x/layout.tsx',
        'app/(app)/x/y/loading.tsx',
        'app/(app)/z/layout.tsx',
        'app/(app)/z/page.tsx',
        'app/(app)/zz/loading.tsx',
      ]),
    ).toEqual(['app/layout.tsx', 'app/(app)/x/layout.tsx']);
  });
});
