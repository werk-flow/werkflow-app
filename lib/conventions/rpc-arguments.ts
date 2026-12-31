import ts from 'typescript';
import { mayBeReplaced, symbolOf } from './bindings';
import { enclosingFunction, unwrap } from './query-chains';

/**
 * What arguments show of the organization: its values on any path, and whether
 * one of them is always passed. `not-shown` is a declaration without it whose
 * value may have changed: no reason to excuse the call, but a spread of it may
 * replace an organization that stands before it.
 */
type ShownOrganization = { values: ts.Expression[]; passed: 'always' | 'never' | 'not-shown' | 'unknown' };

/** Whether nothing that the arguments show names the organization. */
export function leavesOut({ passed }: ShownOrganization): boolean {
  return passed === 'never' || passed === 'not-shown';
}

const UNREADABLE: ShownOrganization = { values: [], passed: 'unknown' };

/** The value of each declaration of a name: its initializer, or undefined for a parameter, a pattern or an import. */
function declaredValues(name: ts.Identifier): (ts.Expression | undefined)[] {
  return (symbolOf(name)?.declarations ?? []).map((declaration) =>
    ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined,
  );
}

/** Whether the function that uses the name also declares it. One declared outside runs at another time, so what it holds here is not shown. */
export function isOwnBinding(name: ts.Identifier): boolean {
  const user = enclosingFunction(name);
  return (symbolOf(name)?.declarations ?? []).every((declaration) => enclosingFunction(declaration) === user);
}

/** The value a name holds: that of its only declaration, when nothing can replace it or one of these members. */
export function heldValue(name: ts.Identifier, members: readonly string[]): ts.Expression | undefined {
  const [value, ...others] = declaredValues(name);
  return others.length > 0 || mayBeReplaced(name, members) ? undefined : value;
}

const NOTHING: ShownOrganization = { values: [], passed: 'never' };

/** Values of which one is passed: never the organization when none can name it, and otherwise not known. */
function anyOf(shown: readonly ShownOrganization[]): ShownOrganization {
  const values = shown.flatMap((one) => one.values);
  if (shown.every(({ passed }) => passed === 'never')) return { values, passed: 'never' };
  return { values, passed: shown.every(leavesOut) ? 'not-shown' : 'unknown' };
}

/**
 * Reads an object literal, `rpcArgs(name, {...})`, a condition, a binding of the
 * same function and spreads of these. Anything else is unreadable, a helper's
 * answer included: what it returns depends on code this scan does not run. So
 * is a cycle, and a name that is declared twice, written later or declared
 * outside the function, whose declared values are all still shown.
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
    const passed = parts.findLast((part) => part.passed !== 'never')?.passed ?? 'never';
    return { values, passed: passed === 'not-shown' && !parts.every(leavesOut) ? 'unknown' : passed };
  }
  if (ts.isConditionalExpression(node)) return anyOf([read(node.whenTrue), read(node.whenFalse)]);
  // `condition && { … }` spreads nothing when the condition fails.
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    return anyOf([read(node.right), NOTHING]);
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'rpcArgs')
    return shownOrganization(node.arguments[1], names, path);
  if (!ts.isIdentifier(node)) return UNREADABLE;
  const held = isOwnBinding(node) ? heldValue(node, names) : undefined;
  if (held) return read(held);
  const declared = anyOf(declaredValues(node).map(read));
  return { ...declared, passed: leavesOut(declared) ? 'not-shown' : 'unknown' };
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
