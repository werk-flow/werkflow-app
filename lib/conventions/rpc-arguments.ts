import ts from 'typescript';
import { enclosingFunction, isAssignmentOperator, unwrap } from './query-chains';

/** What arguments show of the organization: its values on any path, and whether one of them is always passed. */
type ShownOrganization = { values: ts.Expression[]; passed: 'always' | 'never' | 'unknown' };

const UNREADABLE: ShownOrganization = { values: [], passed: 'unknown' };

/** The initializers of every declaration of the name in the function, nested ones, parameters and patterns included. */
function declaredValues(scope: ts.Node, name: string): (ts.Expression | undefined)[] {
  const values: (ts.Expression | undefined)[] = [];
  ts.forEachChild(scope, function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name)
      values.push(node.initializer);
    else if (
      (ts.isParameter(node) || ts.isBindingElement(node) || ts.isFunctionDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      node.name.text === name
    )
      values.push(undefined);
    ts.forEachChild(node, visit);
  });
  return values;
}

/** Whether the function assigns to the name or to a property of it, so its declaration does not show what it holds. */
function isWrittenLater(scope: ts.Node, name: string): boolean {
  return (
    ts.forEachChild(scope, function visit(node): true | undefined {
      if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
        let target = unwrap(node.left);
        while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target))
          target = unwrap(target.expression);
        if (ts.isIdentifier(target) && target.text === name) return true;
      }
      return ts.forEachChild(node, visit);
    }) ?? false
  );
}

/** Values that may be passed: never the organization when none can name it, and otherwise not known. */
function anyOf(shown: readonly ShownOrganization[]): ShownOrganization {
  const never = shown.length > 0 && shown.every(({ passed }) => passed === 'never');
  return { values: shown.flatMap(({ values }) => values), passed: never ? 'never' : 'unknown' };
}

/**
 * Reads an object literal, `rpcArgs(name, {...})`, a condition, a binding of the
 * same function and spreads of these. Anything else is unreadable, a helper's
 * answer included: what it returns depends on code this scan does not run. So
 * is a cycle, and a name the function declares twice, whose values are all
 * still shown.
 */
export function shownOrganization(
  argument: ts.Expression | undefined,
  names: readonly string[],
  visited: ReadonlySet<ts.Node> = new Set(),
): ShownOrganization {
  if (!argument) return { values: [], passed: 'never' };
  const node = unwrap(argument);
  if (visited.has(node)) return UNREADABLE;
  const path = new Set(visited).add(node);
  const read = (value: ts.Expression | undefined): ShownOrganization =>
    value ? shownOrganization(value, names, path) : UNREADABLE;
  if (ts.isObjectLiteralExpression(node)) {
    const parts = node.properties.map((property) =>
      ts.isSpreadAssignment(property) ? read(property.expression) : shownByProperty(property, names),
    );
    const values = parts.flatMap((part) => part.values);
    // The last part that can name the organization decides: an unread one after it may replace it.
    return { values, passed: parts.findLast(({ passed }) => passed !== 'never')?.passed ?? 'never' };
  }
  if (ts.isConditionalExpression(node)) return anyOf([read(node.whenTrue), read(node.whenFalse)]);
  // `condition && { … }` spreads nothing when the condition fails.
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    return anyOf([read(node.right)]);
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'rpcArgs')
    return shownOrganization(node.arguments[1], names, path);
  if (!ts.isIdentifier(node)) return UNREADABLE;
  const scope = enclosingFunction(node) ?? node.getSourceFile();
  const declared = declaredValues(scope, node.text).map(read);
  const [only] = declared;
  return only && declared.length === 1 && !isWrittenLater(scope, node.text)
    ? only
    : { ...anyOf(declared), passed: 'unknown' };
}

function shownByProperty(
  property: Exclude<ts.ObjectLiteralElementLike, ts.SpreadAssignment>,
  names: readonly string[],
): ShownOrganization {
  if (!property.name || ts.isComputedPropertyName(property.name)) return UNREADABLE;
  if (!names.includes(property.name.text)) return { values: [], passed: 'never' };
  if (ts.isShorthandPropertyAssignment(property)) return { values: [property.name], passed: 'always' };
  return ts.isPropertyAssignment(property)
    ? { values: [property.initializer], passed: 'always' }
    : UNREADABLE;
}
