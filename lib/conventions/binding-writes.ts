import ts from 'typescript';
import { isAssignmentOperator, stringValue, unwrap } from './query-chains';

/** For each written name, the first member each write goes to, or undefined for the whole value or a computed member. */
type Writes = ReadonlyMap<string, readonly (string | undefined)[]>;

const writesByScope = new WeakMap<ts.Node, Writes>();

/** Every place a target writes to: the target itself, or each place inside a destructuring pattern. */
function writtenPlaces(target: ts.Expression): ts.Expression[] {
  const place = unwrap(target);
  if (ts.isArrayLiteralExpression(place)) return place.elements.flatMap(writtenPlaces);
  if (ts.isSpreadElement(place)) return writtenPlaces(place.expression);
  // `[place = fallback] = …`
  if (ts.isBinaryExpression(place)) return writtenPlaces(place.left);
  if (!ts.isObjectLiteralExpression(place)) return [place];
  return place.properties.flatMap((property) => {
    if (ts.isShorthandPropertyAssignment(property)) return [property.name];
    if (ts.isSpreadAssignment(property)) return writtenPlaces(property.expression);
    return ts.isPropertyAssignment(property) ? writtenPlaces(property.initializer) : [];
  });
}

/** What a node writes to: an assignment, `delete`, or the head of `for (place of …)`. */
function writeTarget(node: ts.Node): ts.Expression | undefined {
  if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) return node.left;
  if (ts.isDeleteExpression(node)) return node.expression;
  return (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
    !ts.isVariableDeclarationList(node.initializer)
    ? node.initializer
    : undefined;
}

function writesIn(scope: ts.Node): Writes {
  const known = writesByScope.get(scope);
  if (known) return known;
  const writes = new Map<string, (string | undefined)[]>();
  ts.forEachChild(scope, function visit(node) {
    const target = writeTarget(node);
    for (const place of target ? writtenPlaces(target) : []) {
      let owner = place;
      let member: string | undefined;
      while (ts.isPropertyAccessExpression(owner) || ts.isElementAccessExpression(owner)) {
        member = ts.isPropertyAccessExpression(owner)
          ? owner.name.text
          : stringValue(unwrap(owner.argumentExpression));
        owner = unwrap(owner.expression);
      }
      if (ts.isIdentifier(owner)) writes.set(owner.text, [...(writes.get(owner.text) ?? []), member]);
    }
    ts.forEachChild(node, visit);
  });
  writesByScope.set(scope, writes);
  return writes;
}

/**
 * Whether a write in the scope, nested functions included, can replace the
 * name's value or one of these members, so its declaration does not show what
 * it holds. A write to another member leaves them as declared. A change made
 * by a call, such as `Object.assign(name, …)`, is not seen.
 */
export function mayBeReplaced(scope: ts.Node, name: string, members: readonly string[]): boolean {
  return (writesIn(scope).get(name) ?? []).some((member) => member === undefined || members.includes(member));
}
