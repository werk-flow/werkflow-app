import ts from 'typescript';
import { symbolOf } from './bindings';

// Which actions a boundary file drives into a refusal. A refusal code somewhere
// in the file proves nothing about an action that another line drives only with
// invalid input, so the code has to stand at the action's own call. Three forms do:
//
//   assert.deepEqual(await action(id), { success: false, error: 'not_authorized' });
//   await assertRefused(world, [['action', () => action(id)]], notAuthorized, 'none');
//   for (const call of [() => action(id)]) assert.deepEqual(await call(), notAuthorized);
//
// A name stands for what it was declared with: a constant, a result, a loop
// variable, or a helper function that holds the code or the call.

/** The codes that refuse a caller or a row, never an input. An area's general failure code is none. */
const REFUSAL = /^(?:no_active_org|not_a_member|forbidden|(?:\w+_)?not_authorized|\w+_not_found)$/;

/** The actions an expression names, and whether it holds a refusal code. */
type Carried = { readonly actions: readonly string[]; readonly refuses: boolean };

const NOTHING: Carried = { actions: [], refuses: false };

const isProof = ({ actions, refuses }: Carried): boolean => refuses && actions.length > 0;

const allCarried = (parts: readonly Carried[]): Carried => ({
  actions: parts.flatMap((part) => part.actions),
  refuses: parts.some((part) => part.refuses),
});

/** What a declared name stands for: its initializer, the list its loop runs over, or its function's body. */
function declaredWith(declaration: ts.Node | undefined): ts.Node | undefined {
  let node = declaration;
  while (node && ts.isBindingElement(node)) node = node.parent.parent;
  if (!node) return undefined;
  if (ts.isFunctionDeclaration(node)) return node.body;
  if (!ts.isVariableDeclaration(node)) return undefined;
  const loop = node.parent.parent;
  return node.initializer ?? (ts.isForOfStatement(loop) ? loop.expression : undefined);
}

/** `save` for `save(id)` and `actions.save(id)`; empty for a call of anything else. */
function calledName({ expression }: ts.CallExpression): string {
  if (ts.isIdentifier(expression)) return expression.text;
  return ts.isPropertyAccessExpression(expression) ? expression.name.text : '';
}

/** The expression a statement is judged by; the statements of a nested block are judged by themselves. */
function judgedExpression(node: ts.Node): ts.Expression | undefined {
  if (ts.isExpressionStatement(node)) return node.expression;
  return ts.isVariableDeclaration(node) ? node.initializer : undefined;
}

/** The actions of `names` whose own call in this file is expected to end in a refusal code. */
export function refusedActions(source: ts.SourceFile, names: ReadonlySet<string>): ReadonlySet<string> {
  const refused = new Set<string>();
  const byOrigin = new Map<ts.Node, Carried>();

  /** Records what an expression proves; its refusal is then spent and reaches no other action. */
  function settled(value: Carried): Carried {
    if (!isProof(value)) return value;
    for (const action of value.actions) refused.add(action);
    return { actions: value.actions, refuses: false };
  }

  function declaredValue(name: ts.Identifier): Carried {
    const origin = declaredWith(symbolOf(name)?.valueDeclaration);
    if (!origin) return NOTHING;
    const known = byOrigin.get(origin);
    if (known) return known;
    byOrigin.set(origin, NOTHING); // a declaration that leads back to itself
    const value = carriedBy(origin, true);
    // A declaration that holds both is judged where it stands: what it refuses says nothing about its user.
    const own = { actions: value.actions, refuses: value.refuses && value.actions.length === 0 };
    byOrigin.set(origin, own);
    return own;
  }

  function carriedBy(node: ts.Node, intoBlocks: boolean): Carried {
    if (ts.isTypeNode(node) || (ts.isBlock(node) && !intoBlocks)) return NOTHING;
    if (ts.isStringLiteralLike(node)) return { actions: [], refuses: REFUSAL.test(node.text) };
    // An index picks one row of a table, and this scan does not read which.
    if (ts.isElementAccessExpression(node)) return NOTHING;
    if (ts.isIdentifier(node))
      return names.has(node.text) ? { actions: [node.text], refuses: false } : declaredValue(node);
    if (ts.isPropertyAccessExpression(node))
      return carriedBy(names.has(node.name.text) ? node.name : node.expression, intoBlocks);
    // An argument of the action is input: what another action returned is not refused by being passed on.
    if (ts.isCallExpression(node) && names.has(calledName(node)))
      return carriedBy(node.expression, intoBlocks);
    return partsOf(node, intoBlocks);
  }

  function partsOf(node: ts.Node, intoBlocks: boolean): Carried {
    const parts: Carried[] = [];
    ts.forEachChild(node, (child) => void parts.push(carriedBy(child, intoBlocks)));
    // Rows that name their own answer: a refusal in one row proves nothing about its neighbor.
    return allCarried(ts.isArrayLiteralExpression(node) && parts.some(isProof) ? parts.map(settled) : parts);
  }

  ts.forEachChild(source, function visit(node) {
    const expression = judgedExpression(node);
    if (expression) settled(carriedBy(expression, false));
    ts.forEachChild(node, visit);
  });
  return refused;
}
