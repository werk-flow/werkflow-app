import ts from 'typescript';
import { enclosingFunction, isAssignmentOperator, stringValue, unwrap } from './query-chains';

// What a name in one file is bound to, and what can change it afterwards. The
// scans of one file resolve a name through its symbol, never through its text:
// a sibling block or another function may declare the same name.

const checkers = new WeakMap<ts.SourceFile, ts.TypeChecker>();

/** A checker over this one file: enough to bind every local name to its declaration. */
function checkerFor(source: ts.SourceFile): ts.TypeChecker {
  const cached = checkers.get(source);
  if (cached) return cached;
  const host: ts.CompilerHost = {
    getSourceFile: (fileName) => (fileName === source.fileName ? source : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => undefined,
    getCurrentDirectory: () => '',
    getCanonicalFileName: (fileName) => fileName,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (fileName) => fileName === source.fileName,
    readFile: () => undefined,
  };
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, types: [] };
  const checker = ts.createProgram({ rootNames: [source.fileName], options, host }).getTypeChecker();
  checkers.set(source, checker);
  return checker;
}

/** The member that `value.name` or `value['name']` reads; undefined for any other expression and a computed key. */
export function accessedMember(node: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return ts.isElementAccessExpression(node) ? stringValue(unwrap(node.argumentExpression)) : undefined;
}

/** The binding a name reads or writes; in `{ name }` that is the variable, not the property. */
export function symbolOf(name: ts.Identifier): ts.Symbol | undefined {
  const checker = checkerFor(name.getSourceFile());
  return ts.isShorthandPropertyAssignment(name.parent) && name.parent.name === name
    ? checker.getShorthandAssignmentValueSymbol(name.parent)
    : checker.getSymbolAtLocation(name);
}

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

/** The methods that hand each element of their receiver to a callback. */
const ELEMENT_METHODS = new Set(['map', 'flatMap', 'filter', 'forEach']);

/** The list whose elements an inline callback receives first: `rows` for `row` in `rows.map((row) => …)`. */
export function iteratedList(callback: ts.Node, index: number): ts.Expression | undefined {
  const call = callback.parent;
  if (index !== 0 || !ts.isCallExpression(call) || call.arguments[0] !== callback) return undefined;
  const callee = call.expression;
  return ts.isPropertyAccessExpression(callee) && ELEMENT_METHODS.has(callee.name.text)
    ? callee.expression
    : undefined;
}

/** The list a name runs over: that of its `for … of`, or of the callback whose first parameter it is. */
function listBehind(
  declaration: ts.VariableDeclaration | ts.ParameterDeclaration,
): ts.Expression | undefined {
  if (ts.isParameter(declaration))
    return iteratedList(declaration.parent, declaration.parent.parameters.indexOf(declaration));
  const loop = declaration.parent.parent;
  return ts.isForOfStatement(loop) ? loop.expression : undefined;
}

/** What a name starts as: its initializer, or each element of the array literal it runs over. */
function startValues(
  declaration: ts.VariableDeclaration | ts.ParameterDeclaration,
): readonly ts.Expression[] {
  if (declaration.initializer) return [declaration.initializer];
  const list = listBehind(declaration);
  const elements = list && unwrap(list);
  return elements && ts.isArrayLiteralExpression(elements) ? elements.elements : [];
}

/** Whether a name can stand for the object of a binding: `draft` for `args` after `const draft = args` or in `for (const draft of [args])`. */
function standsFor(
  name: ts.Symbol | undefined,
  binding: ts.Symbol,
  seen: readonly ts.Symbol[] = [],
): boolean {
  if (!name || name === binding) return name === binding;
  const declaration = name.valueDeclaration;
  if (seen.includes(name) || !declaration) return false;
  if (!ts.isVariableDeclaration(declaration) && !ts.isParameter(declaration)) return false;
  return startValues(declaration)
    .map(unwrap)
    .some((value) => ts.isIdentifier(value) && standsFor(symbolOf(value), binding, [...seen, name]));
}

/** A write: the binding it starts from, and the member it ends in, or undefined for the whole value or a computed member. */
type Write = { place: ts.Expression; symbol: ts.Symbol | undefined; member: string | undefined };

const writesByFile = new WeakMap<ts.SourceFile, readonly Write[]>();

function writesIn(source: ts.SourceFile): readonly Write[] {
  const known = writesByFile.get(source);
  if (known) return known;
  const writes: Write[] = [];
  ts.forEachChild(source, function visit(node) {
    const target = writeTarget(node);
    for (const place of target ? writtenPlaces(target) : []) {
      let owner = place;
      while (ts.isPropertyAccessExpression(owner) || ts.isElementAccessExpression(owner))
        owner = unwrap(owner.expression);
      writes.push({
        place,
        symbol: ts.isIdentifier(owner) ? symbolOf(owner) : undefined,
        member: accessedMember(place),
      });
    }
    ts.forEachChild(node, visit);
  });
  writesByFile.set(source, writes);
  return writes;
}

/**
 * Whether a write in the file can replace the binding's value or one of these
 * members, so its declaration does not show what it holds. In the function
 * that declares it, a write to such a member counts through any name, which may
 * be an alias or a loop variable; a write to a computed member counts through
 * the name and its aliases; a write to another member never does. A change
 * made inside a call, such as `Object.assign(name, …)`, is not seen.
 */
export function mayBeReplaced(name: ts.Identifier, members: readonly string[]): boolean {
  const symbol = symbolOf(name);
  const owners = (symbol?.declarations ?? []).map((node) => enclosingFunction(node) ?? node.getSourceFile());
  return writesIn(name.getSourceFile()).some(({ place, symbol: written, member }) => {
    if (member === undefined)
      return written === symbol || (!ts.isIdentifier(place) && !!symbol && standsFor(written, symbol));
    if (!members.includes(member)) return false;
    return written === symbol || owners.some((owner) => owner.pos <= place.pos && place.end <= owner.end);
  });
}
