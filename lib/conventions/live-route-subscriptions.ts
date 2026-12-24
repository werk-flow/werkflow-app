import ts from 'typescript';
import { liveCalleeName } from './live-read-dependencies';
import { liveSubscriptionAt } from './live-subscriptions';
import { liveBindingValue, liveValueDeclaration } from './live-view-program';
import { stringValue, unwrap } from './query-chains';

/** The actual page body, rather than every declaration in its module. */
export function liveRouteRoot(source: ts.SourceFile): ts.Node | undefined {
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement)) {
      const value = unwrap(statement.expression);
      return ts.isArrowFunction(value) || ts.isFunctionExpression(value) ? value.body : value;
    }
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
    )
      return statement.body;
  }
  return undefined;
}

/** Follow only rendered components and called hooks/helpers, including literal lazy imports. */
export function routeSubscriptions(
  program: ts.Program,
  root: ts.Node,
): { refreshes: boolean; tables: Set<string> } {
  const checker = program.getTypeChecker();
  const seen = new Set<ts.Node>();
  const tables = new Set<string>();
  let refreshes = false;
  function declarationValue(declaration: ts.Declaration | undefined): void {
    if (!declaration) return;
    if (ts.isFunctionDeclaration(declaration) && declaration.body) {
      visit(declaration.body);
      return;
    }
    const value = liveBindingValue(checker, declaration);
    if (!value) return;
    const lazy = lazyComponentBodies(checker, value);
    if (lazy.length) {
      for (const body of lazy) declarationValue(body);
      return;
    }
    visit(ts.isArrowFunction(value) || ts.isFunctionExpression(value) ? value.body : value);
  }
  function visit(node: ts.Node): void {
    if (seen.has(node) || ts.isTypeNode(node) || ts.isFunctionLike(node)) return;
    seen.add(node);
    const subscription = liveSubscriptionAt(checker, node);
    if (subscription) {
      if (subscription.hook !== 'useLiveView') {
        refreshes = true;
        for (const table of subscription.tables) tables.add(table);
      }
      return;
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      /(?:^|\.)(?:memo|forwardRef|lazy|dynamic|useCallback)$/.test(
        liveCalleeName(checker, node.initializer.expression),
      )
    )
      return;
    if (ts.isCallExpression(node)) {
      declarationValue(liveValueDeclaration(checker, node.expression));
      const called = unwrap(node.expression);
      if (ts.isArrowFunction(called) || ts.isFunctionExpression(called)) visit(called.body);
      else visit(called);
      for (const argument of node.arguments)
        visit(ts.isArrowFunction(argument) || ts.isFunctionExpression(argument) ? argument.body : argument);
      return;
    }
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node))
      declarationValue(liveValueDeclaration(checker, node.tagName));
    // A definition alone renders nothing. Calls and JSX above enter its body.
    if (ts.isIdentifier(node) && node === root) declarationValue(liveValueDeclaration(checker, node));
    ts.forEachChild(node, visit);
  }
  visit(root);
  return { refreshes, tables };
}

/** The loader of `dynamic((load = () => import('./view')))`, which a caller also starts ahead of the page. */
function assignedValue(node: ts.Expression): ts.Expression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ? unwrap(node.right)
    : node;
}

/** `dynamic`, `lazy`, or a local loader wrapper selecting one export of a literal import. */
function lazyComponentBodies(checker: ts.TypeChecker, root: ts.Expression): ts.Declaration[] {
  const found: ts.Declaration[] = [];
  if (!ts.isCallExpression(root)) return found;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier = node.arguments[0];
      if (!specifier || !stringValue(specifier)) return;
      const symbol = checker.getSymbolAtLocation(specifier);
      if (!symbol) throw new Error(`Cannot resolve lazy live component: ${specifier.getText()}`);
      const access = node.parent;
      const then =
        ts.isPropertyAccessExpression(access) && access.name.text === 'then' ? access.parent : undefined;
      const callback = then && ts.isCallExpression(then) ? then.arguments[0] : undefined;
      const selection =
        callback && ts.isArrowFunction(callback) && !ts.isBlock(callback.body)
          ? unwrap(callback.body)
          : undefined;
      const name = selection && ts.isPropertyAccessExpression(selection) ? selection.name.text : 'default';
      let exported = checker.getExportsOfModule(symbol).find((candidate) => candidate.name === name);
      if (exported && (exported.flags & ts.SymbolFlags.Alias) !== 0)
        exported = checker.getAliasedSymbol(exported);
      if (!exported?.valueDeclaration) throw new Error(`Cannot resolve lazy live export: ${name}`);
      found.push(exported.valueDeclaration);
    }
    ts.forEachChild(node, visit);
  }
  for (const argument of root.arguments) {
    const loader = assignedValue(unwrap(argument));
    if (ts.isArrowFunction(loader) && !ts.isBlock(loader.body)) visit(loader.body);
  }
  return found;
}
