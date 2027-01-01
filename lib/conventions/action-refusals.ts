import ts from 'typescript';
import { isUuid } from '../validation/uuid';
import { symbolOf } from './bindings';

// Which actions a boundary file drives into a refusal. Each proof pairs one
// call of the action with the refusal code that its own answer is compared to:
//
//   assert.deepEqual(await action(id), { success: false, error: 'not_authorized' });
//   await assertRefused(world, [['action', () => action(id)]], notAuthorized, 'none');
//   for (const [call, error] of cases) assert.deepEqual(await call(), { success: false, error });
//
// The scan runs through the file as the test would: a loop over a written list
// row by row, and a helper of the file with the arguments of each call. What it
// cannot pair counts as nothing: a group of answers, a destructured answer, an
// object's property, an indexed row, an `if` branch, what follows a possible
// `continue` or `return`, a `try` with a `catch`, a word where an id belongs,
// and every comparison other than equality. It reads honest tests; one written
// to mislead it is for the review.

/** The codes that refuse a caller or a row. An area's general failure code is none. */
export const REFUSAL_CODE =
  /^(?:no_active_org|not_a_member|forbidden|(?:\w+_)?not_authorized|\w+_not_found)$/;
/** A parameter or property that carries a row, member or organization id. */
export const ID_NAME = /(?:^ids?|Ids?)(?:[A-Z_]|$)|_ids?(?:_|$)/;
const ASSERT_EQUAL = new Set(['equal', 'deepEqual']);
const EXPECT_EQUAL = new Set(['toBe', 'toEqual']);
const TEST_BLOCKS = new Set(['test', 'describe']);
/** How many calls of the file's own functions the scan follows into each other. */
const MAX_DEPTH = 8;

/** Each action with the positions of its arguments that carry no id, where any word is valid input. */
export type ActionArguments = ReadonlyMap<string, ReadonlySet<number>>;

/** An expression with what the names around it stand for at this point of the run. */
type Value = { readonly node: ts.Node; readonly scope: Scope };
type Scope = ReadonlyMap<ts.Symbol, Value>;

const isFunction = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionDeclaration =>
  ts.isArrowFunction(node) || ts.isFunctionDeclaration(node);

/** Whether a statement may leave the loop or function around it, so that what follows it may not run. */
const mayLeave = (node: ts.Node, inLoop = false): boolean =>
  ts.isReturnStatement(node) ||
  (!inLoop && ts.isBreakOrContinueStatement(node)) ||
  (!ts.isFunctionLike(node) &&
    (ts.forEachChild(node, (child) => mayLeave(child, inLoop || ts.isIterationStatement(node, false))) ??
      false));

/** The scope with a parameter or loop variable set; a pattern takes the cells of a written row. */
function withName(scope: Scope, name: ts.BindingName, value: Value | undefined): Scope {
  if (!value || ts.isObjectBindingPattern(name)) return scope;
  if (ts.isIdentifier(name)) {
    const symbol = symbolOf(name);
    return symbol ? new Map([...scope, [symbol, value]]) : scope;
  }
  const row = valueOf(value);
  if (!ts.isArrayLiteralExpression(row.node) || row.node.elements.some(ts.isSpreadElement)) return scope;
  const cells = row.node.elements.map((node) => ({ node, scope: row.scope }));
  return name.elements.reduce(
    (inner, element, index) =>
      ts.isBindingElement(element) ? withName(inner, element.name, cells[index]) : inner,
    scope,
  );
}

const argumentValues = (call: ts.CallExpression, scope: Scope): Value[] =>
  call.arguments.map((node) => ({ node, scope }));

const entered = ({ node, scope }: Value, values: readonly Value[]): Scope =>
  isFunction(node)
    ? node.parameters.reduce((inner, { name }, index) => withName(inner, name, values[index]), scope)
    : scope;

/** What a call of one of the file's own functions returns, when that is one expression. */
function returned(called: Value, values: readonly Value[]): Value | undefined {
  const body = ts.isArrowFunction(called.node) ? called.node.body : undefined;
  return body && !ts.isBlock(body) ? { node: body, scope: entered(called, values) } : undefined;
}

/** What an expression stands for: a name's constant, argument or row, and a local function's result. */
function valueOf({ node, scope }: Value, depth = 0): Value {
  if (depth > MAX_DEPTH * 2) return { node, scope };
  if (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
    return valueOf({ node: node.expression, scope }, depth + 1);
  if (ts.isCallExpression(node)) {
    const result = returned(
      valueOf({ node: node.expression, scope }, depth + 1),
      argumentValues(node, scope),
    );
    return result ? valueOf(result, depth + 1) : { node, scope };
  }
  const symbol = ts.isIdentifier(node) ? symbolOf(node) : undefined;
  const known = symbol && scope.get(symbol);
  if (known) return valueOf(known, depth + 1);
  const declaration = symbol?.valueDeclaration;
  if (declaration && ts.isFunctionDeclaration(declaration)) return { node: declaration, scope };
  const constant =
    declaration &&
    ts.isVariableDeclaration(declaration) &&
    ts.isIdentifier(declaration.name) &&
    declaration.parent.flags & ts.NodeFlags.Const
      ? declaration.initializer
      : undefined;
  return constant ? valueOf({ node: constant, scope }, depth + 1) : { node, scope };
}

/** The rows of a written list, of `list.map(row => …)` and of `Promise.all(list)`; undefined for any other. */
function writtenRows(list: Value): Value[] | undefined {
  const { node, scope } = valueOf(list);
  if (ts.isArrayLiteralExpression(node))
    return node.elements.flatMap((element) =>
      ts.isSpreadElement(element)
        ? (writtenRows({ node: element.expression, scope }) ?? [])
        : [{ node: element, scope }],
    );
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
  const [argument] = argumentValues(node, scope);
  if (!argument) return undefined;
  if (node.expression.getText() === 'Promise.all') return writtenRows(argument);
  if (node.expression.name.text !== 'map') return undefined;
  const mapped = valueOf(argument);
  return writtenRows({ node: node.expression.expression, scope })?.flatMap(
    (row) => returned(mapped, [row]) ?? [],
  );
}

/** A refusal code, or a failure whose `error` is one. */
function isRefusalAnswer(value: Value | undefined): boolean {
  if (!value) return false;
  const { node, scope } = valueOf(value);
  if (ts.isStringLiteralLike(node)) return REFUSAL_CODE.test(node.text);
  if (!ts.isObjectLiteralExpression(node)) return false;
  return node.properties.some((property) => {
    if (property.name?.getText() !== 'error') return false;
    if (ts.isPropertyAssignment(property)) return isRefusalAnswer({ node: property.initializer, scope });
    return ts.isShorthandPropertyAssignment(property) && isRefusalAnswer({ node: property.name, scope });
  });
}

/** Whether an argument holds a word where an id belongs: its answer may come from validation alone. */
function hasMalformedId(argument: Value, isId: boolean): boolean {
  const { node, scope } = valueOf(argument);
  if (ts.isStringLiteralLike(node)) return isId && !isUuid(node.text);
  if (ts.isArrayLiteralExpression(node))
    return node.elements.some((element) => hasMalformedId({ node: element, scope }, isId));
  if (!ts.isObjectLiteralExpression(node)) return false;
  return node.properties.some((property) => {
    if (ts.isSpreadAssignment(property)) return hasMalformedId({ node: property.expression, scope }, false);
    if (ts.isShorthandPropertyAssignment(property))
      return hasMalformedId({ node: property.name, scope }, ID_NAME.test(property.name.text));
    return (
      ts.isPropertyAssignment(property) &&
      hasMalformedId({ node: property.initializer, scope }, ID_NAME.test(property.name.getText()))
    );
  });
}

/** The actions whose own answer this file compares to a refusal code. */
export function refusedActions(source: ts.SourceFile, actions: ActionArguments): ReadonlySet<string> {
  const refused = new Set<string>();

  /** The action that a call of this function or action answers for. */
  function calledAction(called: Value, values: readonly Value[]): string | undefined {
    const result = returned(called, values);
    if (result) return answeringAction(result);
    const name = ts.isPropertyAccessExpression(called.node) ? called.node.name : called.node;
    const words = ts.isIdentifier(name) ? actions.get(name.text) : undefined;
    if (!words || values.some((value, index) => hasMalformedId(value, !words.has(index)))) return undefined;
    return name.getText();
  }

  /** The one action whose answer, or whose answer's `error`, this is. */
  function answeringAction(answer: Value): string | undefined {
    const { node, scope } = valueOf(answer);
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'error')
      return answeringAction({ node: node.expression, scope });
    if (!ts.isCallExpression(node)) return undefined;
    return calledAction(valueOf({ node: node.expression, scope }), argumentValues(node, scope));
  }

  function record(action: string | undefined): void {
    if (action) refused.add(action);
  }

  function runCall(call: ts.CallExpression, scope: Scope, depth: number): void {
    const values = argumentValues(call, scope);
    const [first, second, third] = values;
    if (ts.isPropertyAccessExpression(call.expression)) {
      const { expression: target, name } = call.expression;
      if (target.getText() === 'assert' && ASSERT_EQUAL.has(name.text) && first && isRefusalAnswer(second))
        record(answeringAction(first));
      if (!ts.isCallExpression(target) || target.expression.getText() !== 'expect') return;
      const [answer] = argumentValues(target, scope);
      if (EXPECT_EQUAL.has(name.text) && answer && isRefusalAnswer(first)) record(answeringAction(answer));
      return;
    }
    const called = valueOf({ node: call.expression, scope });
    if (isFunction(called.node)) {
      if (called.node.body && depth < MAX_DEPTH) run(called.node.body, entered(called, values), depth + 1);
    } else if (TEST_BLOCKS.has(call.expression.getText())) {
      if (second && isFunction(second.node) && second.node.body) run(second.node.body, scope, depth);
    } else if (call.expression.getText() === 'assertRefused' && second && isRefusalAnswer(third)) {
      // lib/testing/fixtures/operations-boundary-refusals.ts calls each row's function and compares its answer.
      for (const row of writtenRows(second) ?? []) {
        const { node, scope: rowScope } = valueOf(row);
        const cell = ts.isArrayLiteralExpression(node) ? node.elements[1] : undefined;
        if (cell) record(calledAction(valueOf({ node: cell, scope: rowScope }), []));
      }
    }
  }

  function run(node: ts.Node, scope: Scope, depth: number): void {
    if (ts.isSourceFile(node) || ts.isBlock(node)) {
      for (const statement of node.statements) {
        run(statement, scope, depth);
        if (mayLeave(statement)) break;
      }
    } else if (ts.isExpressionStatement(node) || ts.isAwaitExpression(node)) {
      run(node.expression, scope, depth);
    } else if (ts.isTryStatement(node) && !node.catchClause) {
      run(node.tryBlock, scope, depth);
    } else if (ts.isCallExpression(node)) {
      runCall(node, scope, depth);
    } else if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
      const name = node.initializer.declarations[0]?.name;
      for (const row of writtenRows({ node: node.expression, scope }) ?? [undefined])
        run(node.statement, name ? withName(scope, name, row) : scope, depth);
    }
  }

  run(source, new Map(), 0);
  return refused;
}

/** The actions a file names in its code beyond imports: a comment or a destructured import drives nothing. */
export function namedActions(source: ts.SourceFile, actions: ActionArguments): ReadonlySet<string> {
  const named = new Set<string>();
  ts.forEachChild(source, function visit(node) {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node) && actions.has(node.text) && !ts.isBindingElement(node.parent))
      named.add(node.text);
    ts.forEachChild(node, visit);
  });
  return named;
}
