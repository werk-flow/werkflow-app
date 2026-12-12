// check:changed scans {app,components}/**/*.tsx
// Rule test: every suspense, code-loading and route fallback publishes its mount boundary.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

const OWNER = '@/components/shared/mount-boundary';

function unparenthesized(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? unparenthesized(node.expression) : node;
}

function marked(node: ts.Expression, source: string): boolean {
  const expression = unparenthesized(node);
  if (!ts.isJsxElement(expression) || expression.openingElement.tagName.getText() !== 'MountFallback')
    return false;
  return expression.openingElement.attributes.properties.some(
    (attribute) =>
      ts.isJsxAttribute(attribute) &&
      attribute.name.getText() === 'source' &&
      attribute.initializer &&
      ts.isStringLiteral(attribute.initializer) &&
      attribute.initializer.text === source,
  );
}

function mountProblems(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const problems: string[] = [];
  const dynamicNames = new Set<string>();
  let importsMarker = false;
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (statement.moduleSpecifier.text === 'react' && bindings && ts.isNamedImports(bindings)) {
      if (bindings.elements.some((name) => (name.propertyName ?? name.name).text === 'Suspense'))
        problems.push('Import Suspense from the marked boundary.');
    }
    if (statement.moduleSpecifier.text === 'next/dynamic' && statement.importClause?.name)
      dynamicNames.add(statement.importClause.name.text);
    if (statement.moduleSpecifier.text === OWNER && bindings && ts.isNamedImports(bindings))
      importsMarker = bindings.elements.some((name) => name.name.text === 'MountFallback');
  }
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'Suspense')
      problems.push('A namespace Suspense bypasses the marked boundary.');
    if (ts.isCallExpression(node) && dynamicNames.has(node.expression.getText(source))) {
      const options = node.arguments[1];
      const loading =
        options && ts.isObjectLiteralExpression(options)
          ? options.properties.find(
              (property) => ts.isPropertyAssignment(property) && property.name.getText(source) === 'loading',
            )
          : undefined;
      if (!loading || !ts.isPropertyAssignment(loading))
        problems.push('A dynamic component has an explicit marked loading callback, including an empty one.');
      else {
        const callback = loading.initializer;
        const body = ts.isArrowFunction(callback) || ts.isFunctionExpression(callback) ? callback.body : null;
        const returns =
          body && ts.isBlock(body)
            ? body.statements.flatMap((statement) =>
                ts.isReturnStatement(statement) && statement.expression ? [statement.expression] : [],
              )
            : body
              ? [body]
              : [];
        if (!importsMarker || !returns.length || returns.some((result) => !marked(result, 'code')))
          problems.push('Every dynamic loading callback returns MountFallback source="code".');
      }
    }
    if (file.endsWith('/loading.tsx') && ts.isReturnStatement(node) && node.expression) {
      if (!importsMarker || !marked(node.expression, 'route'))
        problems.push('Every route loading return renders MountFallback source="route".');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const delegatesLoading = source.statements.some(
    (statement) =>
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text.startsWith('@/app/') &&
      statement.moduleSpecifier.text.endsWith('/loading') &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause) &&
      statement.exportClause.elements.some((name) => name.name.text === 'default'),
  );
  if (file.endsWith('/loading.tsx') && !importsMarker && !delegatesLoading)
    problems.push('A route loading entry imports its mount marker.');
  return problems;
}

test('all application fallbacks publish the signal that guards read release', () => {
  const root = resolve(import.meta.dir, '../..');
  const files = ['app', 'components'].flatMap((folder) =>
    readdirSync(resolve(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => `${folder}/${name}`),
  );
  const problems = files
    .filter((file) => file !== 'components/shared/mount-boundary.tsx')
    .flatMap((file) =>
      mountProblems(file, readFileSync(resolve(root, file), 'utf8')).map((problem) => `${file}: ${problem}`),
    );
  expect(problems).toEqual([]);
});

test('raw suspense aliases, namespace access, absent dynamic callbacks and unmarked returns fail', () => {
  expect(mountProblems('page.tsx', "import { Suspense as Boundary } from 'react';")).toHaveLength(1);
  expect(mountProblems('page.tsx', 'const boundary = React.Suspense;')).toHaveLength(1);
  for (const callback of ['', ', {loading:()=>null}', ', {loading:()=> <Skeleton/>}'])
    expect(
      mountProblems('page.tsx', `import lazy from 'next/dynamic'; const View=lazy(load${callback});`),
    ).toHaveLength(1);
  expect(
    mountProblems('app/example/loading.tsx', 'export default function Loading(){return <Skeleton/>}'),
  ).toHaveLength(2);
});

test('the marker is required for null fallbacks too; route and code provenance cannot be swapped', () => {
  const header = `import {MountFallback} from '${OWNER}';`;
  expect(
    mountProblems(
      'page.tsx',
      `${header} import dynamic from 'next/dynamic'; const View=dynamic(load,{loading:()=> <MountFallback source="code">{null}</MountFallback>});`,
    ),
  ).toEqual([]);
  expect(
    mountProblems(
      'app/example/loading.tsx',
      `${header} export default function Loading(){return <MountFallback source="route"><Skeleton/></MountFallback>}`,
    ),
  ).toEqual([]);
  expect(
    mountProblems(
      'app/example/loading.tsx',
      `${header} export default function Loading(){return <MountFallback source="code"><Skeleton/></MountFallback>}`,
    ),
  ).toHaveLength(1);
});
