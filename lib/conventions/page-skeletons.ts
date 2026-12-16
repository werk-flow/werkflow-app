import ts from 'typescript';
import { moduleSpecifierOf, namedBindings } from './module-imports';
import { parseProductSource } from './product-sources';

/** The component a page shows while it loads, and the module it imports it from. */
type OwnSkeleton = { component: string; specifier: string };

function defaultFunction(source: ts.SourceFile): ts.FunctionDeclaration | null {
  for (const statement of source.statements) {
    if (!ts.isFunctionDeclaration(statement)) continue;
    const kinds = (ts.getModifiers(statement) ?? []).map((modifier) => modifier.kind);
    if (!kinds.includes(ts.SyntaxKind.DefaultKeyword)) continue;
    // An async page waits before it returns its boundary, so nothing shows its skeleton meanwhile.
    return kinds.includes(ts.SyntaxKind.AsyncKeyword) ? null : statement;
  }
  return null;
}

/** The name of `X` in a returned `<Suspense fallback={<X />}>`, the page's outermost element. */
function suspenseFallback(page: ts.FunctionDeclaration): string | null {
  const [only, ...others] = page.body?.statements ?? [];
  if (!only || others.length > 0 || !ts.isReturnStatement(only) || !only.expression) return null;
  let returned: ts.Expression = only.expression;
  while (ts.isParenthesizedExpression(returned)) returned = returned.expression;
  if (!ts.isJsxElement(returned) || returned.openingElement.tagName.getText() !== 'Suspense') return null;
  for (const attribute of returned.openingElement.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== 'fallback') continue;
    const value = attribute.initializer;
    const shown = value && ts.isJsxExpression(value) ? value.expression : undefined;
    return shown && ts.isJsxSelfClosingElement(shown) ? shown.tagName.getText() : null;
  }
  return null;
}

function importedFrom(source: ts.SourceFile, name: string): string | null {
  const declaration = source.statements.find(
    (statement) =>
      ts.isImportDeclaration(statement) && namedBindings(statement).some(({ local }) => local === name),
  );
  return declaration ? moduleSpecifierOf(declaration) : null;
}

/**
 * The skeleton a page shows by itself: its default export only returns
 * `<Suspense fallback={<ItsSkeleton />}>` around the part that reads. Unlike a `loading.tsx`, that
 * boundary covers no route below the page (lib/conventions/route-loading.test.ts).
 */
export function ownSkeletonOf(file: string, text: string): OwnSkeleton | null {
  const source = parseProductSource(file, text);
  const page = defaultFunction(source);
  const component = page && suspenseFallback(page);
  const specifier = component && importedFrom(source, component);
  return component && specifier ? { component, specifier } : null;
}
