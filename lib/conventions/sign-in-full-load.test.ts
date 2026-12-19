// Rule test: a sign-in enters the app with a full document load.
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import { listProductSources, parseProductSource } from './product-sources';

// Tier 2 for "after sign-in the app starts with a full page load" (werk-flow/werkflow-planning#848,
// "Decided without the owner" 26). The fonts use `font-display: optional`, which decides once per
// document: a cold sign-in page may draw the fallback, and a router navigation would carry that
// fallback through the whole first session. A full load (`loadDocument`) starts the app with the
// fonts the sign-in page has cached meanwhile. A module that signs in, by posting the `SIGNED_IN`
// event to /auth/callback, therefore never calls a router's push or replace.

/** Whether the source posts the `SIGNED_IN` event: an object property `event: 'SIGNED_IN'`. */
function signsIn(source: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'event' &&
      ts.isStringLiteral(node.initializer) &&
      node.initializer.text === 'SIGNED_IN'
    )
      found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The names a router goes by: `router`, and every name bound to `useRouter()`. */
function routerNames(source: ts.SourceFile): Set<string> {
  const names = new Set(['router']);
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      ts.isIdentifier(node.initializer.expression) &&
      node.initializer.expression.text === 'useRouter'
    )
      names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/** Each router push or replace in the source, as `file:line`. */
function routerNavigations(fileName: string, text?: string): string[] {
  const source = parseProductSource(fileName, text);
  const names = routerNames(source);
  const findings: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ['push', 'replace'].includes(node.expression.name.text) &&
      ts.isIdentifier(node.expression.expression) &&
      names.has(node.expression.expression.text)
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      findings.push(`${fileName}:${line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}

describe('sign-in full load', () => {
  test('no module that signs in navigates with the router', () => {
    const entries = listProductSources().filter((file) => signsIn(parseProductSource(file)));
    expect(entries).toEqual(
      expect.arrayContaining([
        'app/(auth)/login/login-form.tsx',
        'app/(auth)/signup/signup-form.tsx',
        'components/otp-form.tsx',
      ]),
    );
    expect(entries.flatMap((file) => routerNavigations(file))).toEqual([]);
  });

  test('probes: a router push or replace is reported, a full load or a refresh is not', () => {
    const module = (body: string) => `export async function probe(router: Router) { ${body} }`;
    for (const body of [
      "router.replace('/');",
      "router.push('/dashboard');",
      'const nav = useRouter(); nav.push(target);',
    ]) {
      expect(routerNavigations('app/(auth)/probe.tsx', module(body)), body).toHaveLength(1);
    }
    for (const body of [
      "loadDocument('/');",
      'router.refresh();',
      "window.location.replace('/');",
      "const steps = ['/verify']; steps.push('/');",
    ]) {
      expect(routerNavigations('app/(auth)/probe.tsx', module(body)), body).toEqual([]);
    }
  });
});
