import ts from 'typescript';
import { mayBeReplaced } from './binding-writes';
import { enclosingFunction, unwrap } from './query-chains';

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

/** The innermost function around a name that declares it, or the file, with every value declared there. */
function declarationsOf(node: ts.Identifier): { scope: ts.Node; values: (ts.Expression | undefined)[] } {
  for (let scope = enclosingFunction(node); scope; scope = enclosingFunction(scope)) {
    const values = declaredValues(scope, node.text);
    if (values.length > 0) return { scope, values };
  }
  const file = node.getSourceFile();
  return { scope: file, values: declaredValues(file, node.text) };
}

/** The value a name holds: that of its only declaration, when nothing can replace it or one of these members. */
export function heldValue(node: ts.Identifier, members: readonly string[]): ts.Expression | undefined {
  const { scope, values } = declarationsOf(node);
  return values.length === 1 && !mayBeReplaced(scope, node.text, members) ? values[0] : undefined;
}

const NOTHING: ShownOrganization = { values: [], passed: 'never' };

/** Values of which one is passed: known only when all of them agree. */
function anyOf(shown: readonly ShownOrganization[]): ShownOrganization {
  const [first] = shown;
  const agreed = first && shown.every(({ passed }) => passed === first.passed);
  return { values: shown.flatMap(({ values }) => values), passed: agreed ? first.passed : 'unknown' };
}

/**
 * Reads an object literal, `rpcArgs(name, {...})`, a condition, a binding of the
 * file and spreads of these. Anything else is unreadable, a helper's
 * answer included: what it returns depends on code this scan does not run. So
 * is a cycle, and a name that is declared twice or written later, whose
 * declared values are all still shown.
 */
export function shownOrganization(
  argument: ts.Expression | undefined,
  names: readonly string[],
  visited: ReadonlySet<ts.Node> = new Set(),
): ShownOrganization {
  if (!argument) return NOTHING;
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
    return anyOf([read(node.right), NOTHING]);
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'rpcArgs')
    return shownOrganization(node.arguments[1], names, path);
  if (!ts.isIdentifier(node)) return UNREADABLE;
  const held = heldValue(node, names);
  if (held) return read(held);
  return { ...anyOf(declarationsOf(node).values.map(read)), passed: 'unknown' };
}

function shownByProperty(
  property: Exclude<ts.ObjectLiteralElementLike, ts.SpreadAssignment>,
  names: readonly string[],
): ShownOrganization {
  if (!property.name || ts.isComputedPropertyName(property.name)) return UNREADABLE;
  if (!names.includes(property.name.text)) return NOTHING;
  if (ts.isShorthandPropertyAssignment(property)) return { values: [property.name], passed: 'always' };
  return ts.isPropertyAssignment(property)
    ? { values: [property.initializer], passed: 'always' }
    : UNREADABLE;
}
