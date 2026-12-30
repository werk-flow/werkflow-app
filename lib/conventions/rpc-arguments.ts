import ts from 'typescript';
import { bindingInitializer, enclosingFunction, unwrap } from './query-chains';

/** What arguments show of the organization: its values on any path, and whether one of them is always passed. */
type ShownOrganization = { values: ts.Expression[]; passed: 'always' | 'never' | 'unknown' };

const UNREADABLE: ShownOrganization = { values: [], passed: 'unknown' };

/**
 * Reads an object literal, `rpcArgs(name, {...})`, a binding of the same
 * function and spreads of these. Anything else is unreadable, a helper's answer
 * included: what it returns depends on code this scan does not run. A cycle
 * is unreadable too.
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
  if (ts.isObjectLiteralExpression(node)) {
    const parts = node.properties.map((property) => shownByProperty(property, names, path));
    const values = parts.flatMap((part) => part.values);
    if (parts.some(({ passed }) => passed === 'always')) return { values, passed: 'always' };
    return { values, passed: parts.every(({ passed }) => passed === 'never') ? 'never' : 'unknown' };
  }
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'rpcArgs')
    return shownOrganization(node.arguments[1], names, path);
  if (!ts.isIdentifier(node)) return UNREADABLE;
  const initializer = bindingInitializer(enclosingFunction(node) ?? node.getSourceFile(), node.text);
  return initializer ? shownOrganization(initializer, names, path) : UNREADABLE;
}

function shownByProperty(
  property: ts.ObjectLiteralElementLike,
  names: readonly string[],
  visited: ReadonlySet<ts.Node>,
): ShownOrganization {
  if (ts.isSpreadAssignment(property)) {
    const branches = conditionalBranches(unwrap(property.expression));
    if (!branches) return shownOrganization(property.expression, names, visited);
    // A condition may leave out what one side names, so it never counts as always passed.
    const shown = branches.map((branch) => shownOrganization(branch, names, visited));
    return {
      values: shown.flatMap(({ values }) => values),
      passed: shown.every(({ passed }) => passed === 'never') ? 'never' : 'unknown',
    };
  }
  if (!property.name || ts.isComputedPropertyName(property.name)) return UNREADABLE;
  if (!names.includes(property.name.text)) return { values: [], passed: 'never' };
  if (ts.isShorthandPropertyAssignment(property)) return { values: [property.name], passed: 'always' };
  return ts.isPropertyAssignment(property)
    ? { values: [property.initializer], passed: 'always' }
    : UNREADABLE;
}

/** What `condition ? a : b` or `condition && a` spreads. */
function conditionalBranches(node: ts.Expression): ts.Expression[] | undefined {
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ? [node.right]
    : undefined;
}
