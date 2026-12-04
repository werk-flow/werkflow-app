import ts from 'typescript';
import { liveCalleeName } from './live-read-dependencies';
import { subscriptionTables } from './live-table-values';
import { liveOption, liveValueDeclaration } from './live-view-program';

export type LiveSubscription = {
  node: ts.Node;
  hook: string;
  tables: Set<string>;
  read: ts.Expression | undefined;
};

/** One hook, or the shared route-refresh forwarder at its actual prop site. */
export function liveSubscriptionAt(checker: ts.TypeChecker, node: ts.Node): LiveSubscription | undefined {
  if (
    ts.isCallExpression(node) &&
    node.getSourceFile().fileName !== 'components/shared/live-route-refresh.tsx'
  ) {
    const hook = liveCalleeName(checker, node.expression);
    if (hook === 'useLiveView' || hook === 'useRealtimeRouterRefresh')
      return {
        node,
        hook,
        tables: subscriptionTables(checker, liveOption(node.arguments[0], 'tables')),
        read: liveOption(node.arguments[0], 'read'),
      };
  }
  if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
    const declaration = liveValueDeclaration(checker, node.tagName);
    if (declaration?.getSourceFile().fileName === 'components/shared/live-route-refresh.tsx') {
      const tables = node.attributes.properties.find(
        (p) => ts.isJsxAttribute(p) && p.name.getText() === 'tables',
      );
      const expression =
        tables && ts.isJsxAttribute(tables) && tables.initializer && ts.isJsxExpression(tables.initializer)
          ? tables.initializer.expression
          : undefined;
      return {
        node,
        hook: 'LiveRouteRefresh',
        tables: subscriptionTables(checker, expression),
        read: undefined,
      };
    }
  }
  return undefined;
}

/** Stable exception identity: named lexical owners and the hook's bound variable. */
export function liveSubscriptionSite(node: ts.Node): string {
  const owners: string[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (!ts.isFunctionLike(parent)) continue;
    const named = ts.getNameOfDeclaration(parent);
    if (named && ts.isIdentifier(named)) owners.unshift(named.text);
    else if (ts.isVariableDeclaration(parent.parent) && ts.isIdentifier(parent.parent.name))
      owners.unshift(parent.parent.name.text);
  }
  if (!owners.length) throw new Error(`${node.getSourceFile().fileName}: name the live view's owner`);
  const holder = node.parent;
  const binding = ts.isVariableDeclaration(holder) ? localBindingNames(holder.name).sort().join('+') : 'read';
  return `${node.getSourceFile().fileName}::${owners.join('.')}::${binding}`;
}

function localBindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? localBindingNames(element.name) : [],
  );
}
