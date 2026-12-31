import ts from 'typescript';
import { callReasons } from './call-reasons';
import { outerLevel, outsideQuotes, type DatabaseFunction } from './database-functions';
import { liveValueDeclaration, liveViewProgram } from './live-view-program';
import { type SourceHost } from './module-imports';
import { chainCalls, continuationCalls, stringValue, unwrap } from './query-chains';

// Source-only check of the reviewed premise at the action boundary. Ordinary
// aggregate ids and retry keys identify an operation, not the reviewed rows.
// This is not a proof of SQL serialization or of the client's snapshot: those
// remain SQL and UI contracts. Only a compared SQL argument or a write filter
// counts; logging, response fields and passing a key only to a read do not.
// An action that needs no premise says why in a comment directly above it:
// `// reviewed-set: <reason> — <why>` (call-reasons.ts).
const REVIEW_ACTION = /^(confirm|discard|remove|book|submit)(?:[A-Z_]|$)/;
const PREMISE =
  /^(?:expected[A-Z_].*|(?:preview|price|reviewed|shown).*(?:Digest|Hash|Fingerprint|Ids)|(?:version|revision)|(?:shown|reviewed|selected)?[A-Za-z]*Ids)$/;
const READ_RPC =
  /^(?:get|list|read|load|find|search|preview|check|is|has|can|count|resolve|evaluate|calculate|compute)_/;
const SQL_WRITE =
  /\b(?:insert\s+into|update\s+(?:only\s+)?[a-z_][a-z_0-9.]*\s+(?:(?:as\s+)?[a-z_][a-z_0-9]*\s+)?set|delete\s+from)\b/;

type Origin = { schema: ts.Expression; path: string[] };
type Scope = { checker: ts.TypeChecker; parameters: ReadonlySet<ts.Declaration> };

/** A value from a parsed caller input, through aliases and object destructuring. */
function inputOrigin(node: ts.Expression, scope: Scope, seen = new Set<ts.Node>()): Origin | undefined {
  const value = unwrap(node);
  if (seen.has(value)) return undefined;
  seen.add(value);
  if (ts.isPropertyAccessExpression(value)) {
    const base = inputOrigin(value.expression, scope, seen);
    if (base) return { ...base, path: [...base.path, value.name.text] };
  }
  if (ts.isCallExpression(value) && ts.isPropertyAccessExpression(value.expression)) {
    const method = value.expression;
    const [argument] = value.arguments;
    if (argument && /^(?:safeParse|parse)$/.test(method.name.text)) {
      const declaration = liveValueDeclaration(scope.checker, unwrap(argument));
      if (declaration && scope.parameters.has(declaration))
        return { schema: method.expression, path: method.name.text === 'safeParse' ? ['safeParse'] : [] };
    }
  }
  if (!ts.isIdentifier(value)) return undefined;
  const declaration = liveValueDeclaration(scope.checker, value);
  if (
    declaration &&
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer &&
    (declaration.parent.flags & ts.NodeFlags.Const) !== 0
  )
    return inputOrigin(declaration.initializer, scope, seen);
  if (declaration && ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent)) {
    const holder = declaration.parent.parent;
    const key = declaration.propertyName ?? declaration.name;
    if (
      ts.isVariableDeclaration(holder) &&
      holder.initializer &&
      ts.isIdentifier(key) &&
      (holder.parent.flags & ts.NodeFlags.Const) !== 0
    ) {
      const base = inputOrigin(holder.initializer, scope, seen);
      if (base) return { ...base, path: [...base.path, key.text] };
    }
  }
  return undefined;
}

/** Schema property paths, including imported/aliased schemas and object composition. */
function schemaPaths(node: ts.Expression, checker: ts.TypeChecker, seen = new Set<ts.Node>()): string[][] {
  const value = unwrap(node);
  if (seen.has(value)) return [];
  const next = new Set(seen).add(value);
  if (ts.isIdentifier(value)) {
    const declaration = liveValueDeclaration(checker, value);
    return declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
      ? schemaPaths(declaration.initializer, checker, next)
      : [];
  }
  if (ts.isObjectLiteralExpression(value))
    return value.properties.flatMap((property) => {
      if (ts.isSpreadAssignment(property)) return schemaPaths(property.expression, checker, next);
      if (!property.name) return [];
      const key =
        ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name) ? property.name.text : null;
      const inner = ts.isPropertyAssignment(property)
        ? property.initializer
        : ts.isShorthandPropertyAssignment(property)
          ? property.name
          : undefined;
      return key && inner ? [[key], ...schemaPaths(inner, checker, next).map((path) => [key, ...path])] : [];
    });
  if (!ts.isCallExpression(value)) return [];
  const method = value.expression;
  // Wrappers such as optional/refine preserve the input's property paths;
  // unions/arrays and extend/merge contribute their nested paths.
  return [
    ...(ts.isPropertyAccessExpression(method) ? schemaPaths(method.expression, checker, next) : []),
    ...value.arguments.flatMap((argument) =>
      ts.isArrayLiteralExpression(argument)
        ? argument.elements.flatMap((element) => schemaPaths(element, checker, next))
        : schemaPaths(argument, checker, next),
    ),
  ];
}

/** Paths within the forwarded value that carry a parsed reviewed premise; [] is the whole value. */
function premisePaths(value: ts.Expression, scope: Scope): string[][] {
  const origin = inputOrigin(value, scope);
  if (origin) {
    if (origin.path[0] === 'safeParse' && origin.path[1] !== 'data') return [];
    const from = origin.path[0] === 'safeParse' ? origin.path.slice(2) : origin.path;
    return schemaPaths(origin.schema, scope.checker)
      .filter(
        (path) =>
          from.every((part, index) => path[index] === part) && path.some((part) => PREMISE.test(part)),
      )
      .map((path) => path.slice(from.length));
  }
  if (!ts.isObjectLiteralExpression(value)) return [];
  return value.properties.flatMap((property) => {
    if (!property.name || !(ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)))
      return [];
    const key = property.name.text;
    const inner = ts.isPropertyAssignment(property)
      ? property.initializer
      : ts.isShorthandPropertyAssignment(property)
        ? property.name
        : undefined;
    return inner ? premisePaths(inner, scope).map((path) => [key, ...path]) : [];
  });
}

function sqlCompares(
  fn: DatabaseFunction | undefined,
  parameter: string,
  paths: readonly string[][],
): boolean {
  if (!fn || !fn.parameters.includes(parameter)) return false;
  // Only predicate regions count, never SET, INSERT values, a response, or a
  // request hash. Quoted SQL is not executable; parameter names are tokens.
  const executable = outsideQuotes(fn.body);
  let body = executable;
  // Restore executable JSON keys only; quoted fake predicates stay masked.
  for (const match of fn.body.matchAll(/->>?\s*'[a-z_0-9]+'/g)) {
    if (body.slice(match.index, match.index + 2) === '->')
      body = body.slice(0, match.index) + match[0] + body.slice(match.index + match[0].length);
  }
  const firstWrite = SQL_WRITE.exec(executable)?.index ?? body.length;
  const refusals = [
    ...executable.matchAll(
      /\b(?:if|elsif)\b((?:(?!\bthen\b)[^;])*)\bthen\b\s*(raise\s+exception\b|return\b(?!\s+(?:next|query)\b))/g,
    ),
  ]
    .filter((match) => match[2] !== 'return' || match.index < firstWrite)
    .map((match) => {
      const condition = match[1] ?? '';
      const start = match.index + match[0].indexOf(condition);
      return body.slice(start, start + condition.length);
    });
  const writes = body.split(';').flatMap((statement) => {
    const code = outerLevel(outsideQuotes(statement));
    if (!SQL_WRITE.test(code)) return [];
    const where = /\bwhere\b/.exec(code)?.index;
    if (where === undefined) return [];
    const returning = /\breturning\b/.exec(code.slice(where))?.index;
    return [statement.slice(where, returning === undefined ? undefined : where + returning)];
  });
  const predicates = [...refusals, ...writes];
  // A JSON object containing a revision is not itself that revision. Compare
  // the complete object or the actual reviewed field, never an id-only extraction.
  const expressions = [
    parameter,
    ...paths
      .filter((path) => path.length > 0 && path.every((part) => /^[a-z_0-9]+$/i.test(part)))
      .map(
        (path) =>
          parameter +
          path
            .map(
              (part, index) => `\\s*${index === path.length - 1 ? '->>' : '->'}\\s*'${part.toLowerCase()}'`,
            )
            .join(''),
      ),
  ];
  return expressions.some((expression) => {
    const suffix = String.raw`\s*(?:(?:\)|::\s*[a-z_][a-z_0-9.]*(?:\[\])?)\s*)*`;
    const operand = String.raw`\b${expression}${expression === parameter ? '\\b' : ''}(?!${suffix}(?:->|#>|\[))`;
    const compared = String.raw`(?:=|<>|!=|is\s+(?:not\s+)?distinct\s+from)`;
    return predicates.some((predicate) =>
      new RegExp(
        String.raw`${operand}${suffix}${compared}|${compared}\s*(?:\(\s*)*${operand}|\bany\s*\(\s*${operand}`,
      ).test(predicate),
    );
  });
}

function rpcGuards(call: ts.CallExpression, scope: Scope, functions: readonly DatabaseFunction[]): boolean {
  const [name, rawArgs] = call.arguments;
  if (!name || !ts.isStringLiteralLike(name) || READ_RPC.test(name.text) || !rawArgs) return false;
  const args =
    ts.isCallExpression(rawArgs) &&
    ts.isIdentifier(rawArgs.expression) &&
    rawArgs.expression.text === 'rpcArgs'
      ? rawArgs.arguments[1]
      : rawArgs;
  if (!args || !ts.isObjectLiteralExpression(args)) return false;
  const targets = functions.filter(
    (candidate) =>
      candidate.name === `public.${name.text}` && candidate.parameters.length === args.properties.length,
  );
  return args.properties.some((property) => {
    if (!ts.isPropertyAssignment(property)) return false;
    const parameter =
      ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name) ? property.name.text : '';
    const paths = premisePaths(property.initializer, scope);
    return paths.length > 0 && targets.some((fn) => sqlCompares(fn, parameter, paths));
  });
}

/** Whether a mutation receiver comes from a table builder, through local bindings. */
function tableBuilder(value: ts.Expression, checker: ts.TypeChecker, seen = new Set<ts.Node>()): boolean {
  const node = unwrap(value);
  if (seen.has(node)) return false;
  seen.add(node);
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression))
    return node.expression.name.text === 'from' || tableBuilder(node.expression.expression, checker, seen);
  if (!ts.isIdentifier(node)) return false;
  const declaration = liveValueDeclaration(checker, node);
  return (
    declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer !== undefined &&
    tableBuilder(declaration.initializer, checker, seen)
  );
}

function filteredWrite(call: ts.CallExpression, scope: Scope): boolean | undefined {
  if (
    !ts.isPropertyAccessExpression(call.expression) ||
    !/^(?:update|delete)$/.test(call.expression.name.text) ||
    !tableBuilder(call.expression.expression, scope.checker)
  )
    return undefined;
  const chain = chainCalls(call);
  const calls = [...chain.calls, ...continuationCalls(chain.top, scope.checker)];
  return calls.some(
    ({ method, call: filter }) =>
      /^(?:eq|in|match)$/.test(method) &&
      filter.arguments
        .slice(method === 'match' ? 0 : 1)
        .some((value) => premisePaths(value, scope).length > 0),
  );
}

/**
 * The functions an exported value runs, through `wrap(…)`, `a ?? b`, `a ? b : c`
 * and a named function, also an imported one. Null stands for a part that names
 * no function the scan can read.
 */
function actionFunctions(
  value: ts.Node,
  checker: ts.TypeChecker,
  seen = new Set<ts.Node>(),
): (ts.FunctionLikeDeclaration | null)[] {
  const node = ts.isExpression(value) ? unwrap(value) : value;
  if (seen.has(node)) return [null];
  const next = new Set(seen).add(node);
  const follow = (part: ts.Node): (ts.FunctionLikeDeclaration | null)[] =>
    actionFunctions(part, checker, next);
  if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node))
    return [node];
  if (ts.isVariableDeclaration(node)) return node.initializer ? follow(node.initializer) : [null];
  if (ts.isIdentifier(node)) {
    const declaration = liveValueDeclaration(checker, node);
    return declaration ? follow(declaration) : [null];
  }
  if (ts.isConditionalExpression(node)) return [...follow(node.whenTrue), ...follow(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...follow(node.left), ...follow(node.right)];
  if (!ts.isCallExpression(node)) return [null];
  // An argument without any function is data, such as options. In one with a function, each other branch counts too.
  const wrapped = node.arguments.map(follow).filter((parts) => parts.some((fn) => fn !== null));
  return wrapped.length > 0 ? wrapped.flat() : [null];
}

/** Whether every write of the action carries the reviewed premise. An action without a visible write does not. */
function guardsItsWrites(
  fn: ts.FunctionLikeDeclaration,
  checker: ts.TypeChecker,
  functions: readonly DatabaseFunction[],
): boolean {
  const scope: Scope = { checker, parameters: new Set(fn.parameters) };
  const writes: boolean[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      if (node.expression.name.text === 'rpc') {
        const rpc = stringValue(node.arguments[0]);
        if (!rpc || !READ_RPC.test(rpc)) writes.push(rpcGuards(node, scope, functions));
      } else {
        const guarded = filteredWrite(node, scope);
        if (guarded !== undefined) writes.push(guarded);
      }
    }
    ts.forEachChild(node, visit);
  };
  if (fn.body) visit(fn.body);
  return writes.length > 0 && writes.every(Boolean);
}

type ExportedAction = {
  name: string;
  /** Where the action is declared in this file, or its named export. Null when only `export *` brings it. */
  node: ts.Node | null;
  functions: (ts.FunctionLikeDeclaration | null)[];
};

/** Whether the export exists for the type checker only: `export type { x }`, or `x` from an `import type`. */
function isTypeOnlyExport(exported: ts.Symbol, checker: ts.TypeChecker): boolean {
  return (exported.declarations ?? []).some((declaration) => {
    if (!ts.isExportSpecifier(declaration)) return false;
    const local = checker.getExportSpecifierLocalTargetSymbol(declaration)?.declarations ?? [];
    return ts.isTypeOnlyExportDeclaration(declaration) || local.some(ts.isTypeOnlyImportDeclaration);
  });
}

const isValueStarExport = (statement: ts.Statement): boolean =>
  ts.isExportDeclaration(statement) && !statement.exportClause && !statement.isTypeOnly;

const STAR_EXPORT =
  'comes from an "export *", which can\'t state a reason per action; export the action by name';

/** The module's exported values whose name says that they act on reviewed rows, however they are exported. */
function reviewActions(source: ts.SourceFile, checker: ts.TypeChecker): ExportedAction[] {
  const exporting = checker.getSymbolAtLocation(source);
  return (exporting ? checker.getExportsOfModule(exporting) : []).flatMap((exported) => {
    const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    if (!(symbol.flags & ts.SymbolFlags.Value) || isTypeOnlyExport(exported, checker)) return [];
    // The implementation, not an overload's signature.
    const declaration =
      symbol.declarations?.find((node) => ts.isFunctionDeclaration(node) && node.body) ??
      symbol.valueDeclaration;
    const own = declaration && ts.isFunctionDeclaration(declaration) ? declaration.name?.text : undefined;
    const name = exported.name === 'default' ? (own ?? symbol.name) : exported.name;
    if (!REVIEW_ACTION.test(name)) return [];
    const node =
      [declaration, ...(exported.declarations ?? [])].find((part) => part?.getSourceFile() === source) ??
      null;
    // `export type *` brings no value; every other star export may bring this one.
    if (!node && !source.statements.some(isValueStarExport)) return [];
    return [{ name, node, functions: declaration ? actionFunctions(declaration, checker) : [null] }];
  });
}

/** Why an action writes without the premise its user reviewed. Each action's comment names the fact. */
const REVIEWED_SET_REASONS = {
  'one-row':
    'it acts on the one row whose id the screen showed, and no other change to that row alters what the user decided',
  'new-record': 'it saves what the caller sends and confirms no stored row',
  'compared-out-of-sight': 'the write compares the shown version, on a path the scan cannot follow',
} as const;

/** An action that writes without its premise, with what is wrong with the reason beside it (null: excused). */
export type ReviewedSetFinding = { key: string; problem: string | null };

/**
 * Actions whose parsed input does not reach a compared RPC argument or direct
 * write filter, and the lines of `reviewed-set:` comments that excuse none.
 * An action named in `debt` is known: it takes no comment.
 */
export function reviewedSetFindings(
  files: readonly string[],
  host: SourceHost,
  functions: readonly DatabaseFunction[],
  debt: ReadonlySet<string> = new Set(),
): { findings: ReviewedSetFinding[]; unused: string[] } {
  const program = liveViewProgram(files, host);
  const checker = program.getTypeChecker();
  const findings: ReviewedSetFinding[] = [];
  const unused: string[] = [];
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    const reasons = callReasons(source, 'reviewed-set', REVIEWED_SET_REASONS);
    const useServer = source.statements.some(
      (statement) =>
        ts.isExpressionStatement(statement) && stringValue(statement.expression) === 'use server',
    );
    for (const action of useServer ? reviewActions(source, checker) : []) {
      if (action.functions.every((fn) => fn !== null && guardsItsWrites(fn, checker, functions))) continue;
      const key = `${file}::${action.name}`;
      if (debt.has(key)) findings.push({ key, problem: null });
      else findings.push({ key, problem: action.node ? reasons.problemAt(action.node) : STAR_EXPORT });
    }
    unused.push(...reasons.unused().map((line) => `${file}:${line}`));
  }
  return { findings: findings.sort((a, b) => a.key.localeCompare(b.key)), unused };
}
