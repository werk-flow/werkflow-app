import ts from 'typescript';
import { checkerFor } from './organization-origin';
import { returnedExpressions, unwrap } from './query-chains';

// Whether a database call passes its organization, as far as its file shows
// (lib/conventions/tenant-scope.test.ts). An object literal, a const binding,
// `rpcArgs(name, …)`, a spread of any of these, both sides of a condition and a
// function declared in the same file can be read. Anything else is opaque: a
// parameter, a member of another value, an imported helper.

export type OrganizationArgument =
  /** Every path names it: these values at the call, and these in a function of the same file that built the arguments. */
  | { kind: 'passed'; atCall: ts.Expression[]; inHelper: ts.Expression[] }
  /** The arguments can be read, and on at least one path none of them names it. */
  | { kind: 'omitted' }
  | { kind: 'opaque' };

const MAXIMUM_DEPTH = 8;
const OPAQUE: OrganizationArgument = { kind: 'opaque' };
const OMITTED: OrganizationArgument = { kind: 'omitted' };

const namedAtCall = (value: ts.Expression): OrganizationArgument => ({
  kind: 'passed',
  atCall: [value],
  inHelper: [],
});

/** The values of all the parts that name the organization, or undefined when none does. */
function mergedValues(parts: readonly OrganizationArgument[]): OrganizationArgument | undefined {
  const passed = parts.filter((part) => part.kind === 'passed');
  if (passed.length === 0) return undefined;
  return {
    kind: 'passed',
    atCall: passed.flatMap(({ atCall }) => atCall),
    inHelper: passed.flatMap(({ inHelper }) => inHelper),
  };
}

/** What several paths have in common: one that omits it decides, then one that cannot be read. */
function onEveryPath(paths: readonly OrganizationArgument[]): OrganizationArgument {
  return (
    paths.find(({ kind }) => kind === 'omitted') ??
    paths.find(({ kind }) => kind === 'opaque') ??
    mergedValues(paths) ??
    OPAQUE
  );
}

/** What the properties of one object say together: any that names the organization decides. */
function together(parts: readonly OrganizationArgument[]): OrganizationArgument {
  return mergedValues(parts) ?? parts.find(({ kind }) => kind === 'opaque') ?? OMITTED;
}

/** The declaration a local name is bound to, shadowing respected. */
function boundDeclaration(name: ts.Identifier): ts.Declaration | undefined {
  return checkerFor(name.getSourceFile()).getSymbolAtLocation(name)?.valueDeclaration;
}

/** The initializer of `const name = …`; a `let` may hold another value by the time of the call. */
function constInitializer(declaration: ts.Declaration | undefined): ts.Expression | undefined {
  return declaration &&
    ts.isVariableDeclaration(declaration) &&
    ts.isIdentifier(declaration.name) &&
    (declaration.parent.flags & ts.NodeFlags.Const) !== 0
    ? declaration.initializer
    : undefined;
}

/** Every value a function of the same file returns, or none when the call names no such function. */
function returnedValues(call: ts.CallExpression): ts.Expression[] {
  if (!ts.isIdentifier(call.expression)) return [];
  const declaration = boundDeclaration(call.expression);
  const helper =
    declaration && ts.isFunctionDeclaration(declaration) ? declaration : constInitializer(declaration);
  if (
    !helper ||
    !(ts.isFunctionDeclaration(helper) || ts.isArrowFunction(helper) || ts.isFunctionExpression(helper))
  )
    return [];
  return helper.body ? returnedExpressions(helper.body) : [];
}

function propertyArgument(
  property: ts.ObjectLiteralElementLike,
  names: readonly string[],
  depth: number,
): OrganizationArgument {
  if (ts.isSpreadAssignment(property)) return argumentOf(property.expression, names, depth + 1);
  if (ts.isShorthandPropertyAssignment(property))
    return names.includes(property.name.text) ? namedAtCall(property.name) : OMITTED;
  if (!ts.isPropertyAssignment(property)) return OMITTED;
  if (ts.isComputedPropertyName(property.name)) {
    const key = unwrap(property.name.expression);
    if (!ts.isStringLiteralLike(key)) return OPAQUE;
    return names.includes(key.text) ? namedAtCall(property.initializer) : OMITTED;
  }
  return names.includes(property.name.text) ? namedAtCall(property.initializer) : OMITTED;
}

function argumentOf(value: ts.Expression, names: readonly string[], depth: number): OrganizationArgument {
  if (depth > MAXIMUM_DEPTH) return OPAQUE;
  const node = unwrap(value);
  const next = (expression: ts.Expression): OrganizationArgument => argumentOf(expression, names, depth + 1);
  if (ts.isObjectLiteralExpression(node))
    return together(node.properties.map((property) => propertyArgument(property, names, depth)));
  if (ts.isConditionalExpression(node)) return onEveryPath([next(node.whenTrue), next(node.whenFalse)]);
  if (ts.isBinaryExpression(node)) {
    // `…(condition && { … })` spreads nothing when the condition fails.
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return OMITTED;
    if (
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken
    )
      return onEveryPath([next(node.left), next(node.right)]);
    return OPAQUE;
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) return OMITTED;
  if (ts.isIdentifier(node)) {
    if (node.text === 'undefined') return OMITTED;
    const initializer = constInitializer(boundDeclaration(node));
    return initializer ? next(initializer) : OPAQUE;
  }
  if (!ts.isCallExpression(node)) return OPAQUE;
  if (ts.isIdentifier(node.expression) && node.expression.text === 'rpcArgs') {
    const [, args] = node.arguments;
    return args ? next(args) : OMITTED;
  }
  const built = onEveryPath(returnedValues(node).map(next));
  return built.kind === 'passed'
    ? { kind: 'passed', atCall: [], inHelper: [...built.atCall, ...built.inHelper] }
    : built;
}

/** Whether `.rpc(name, args)` passes an argument with one of the names. */
export function organizationArgument(
  args: ts.Expression | undefined,
  names: readonly string[],
): OrganizationArgument {
  return args ? argumentOf(args, names, 0) : OMITTED;
}
