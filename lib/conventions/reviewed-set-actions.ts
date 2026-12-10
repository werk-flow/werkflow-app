import ts from 'typescript';
import { outsideQuotes, type DatabaseFunction } from './database-functions';
import { liveValueDeclaration, liveViewProgram } from './live-view-program';
import { type SourceHost } from './module-imports';
import { chainCalls, stringValue, unwrap } from './query-chains';

// Source-only check of the reviewed premise at the action boundary. Ordinary
// aggregate ids and retry keys identify an operation, not the reviewed rows.
// This is not a proof of SQL serialization or of the client's snapshot: those
// remain SQL and UI contracts. Only a compared SQL argument or a write filter
// counts; logging, response fields and passing a key only to a read do not.
const REVIEW_ACTION = /^(confirm|discard|remove|book|submit)(?:[A-Z_]|$)/;
const PREMISE =
  /^(?:expected[A-Z_].*|(?:preview|price|reviewed|shown).*(?:Digest|Hash|Fingerprint|Ids)|(?:version|revision)|(?:shown|reviewed|selected)?[A-Za-z]*Ids)$/;
const READ_RPC =
  /^(?:get|list|read|load|find|search|preview|check|is|has|can|count|resolve|evaluate|calculate|compute)_/;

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

function premisePaths(origin: Origin, checker: ts.TypeChecker): string[][] {
  return schemaPaths(origin.schema, checker).filter((path) => {
    // safeParse's result marker is internal; the schema starts after data.
    if (origin.path[0] === 'safeParse' && origin.path[1] !== 'data') return false;
    const from = origin.path[0] === 'safeParse' ? origin.path.slice(2) : origin.path;
    return from.every((part, index) => path[index] === part) && path.some((part) => PREMISE.test(part));
  });
}

/** Input premise carried by the value, including a whole parsed object. */
function carriesPremise(value: ts.Expression, scope: Scope): boolean {
  const origin = inputOrigin(value, scope);
  if (origin) return premisePaths(origin, scope.checker).length > 0;
  if (ts.isObjectLiteralExpression(value))
    return value.properties.some((property) =>
      ts.isPropertyAssignment(property)
        ? carriesPremise(property.initializer, scope)
        : ts.isShorthandPropertyAssignment(property)
          ? carriesPremise(property.name, scope)
          : false,
    );
  if (ts.isArrayLiteralExpression(value))
    return value.elements.some((element) => carriesPremise(element, scope));
  return false;
}

function sqlCompares(fn: DatabaseFunction | undefined, parameter: string): boolean {
  if (!fn || !fn.parameters.includes(parameter)) return false;
  // Only predicate regions count, never SET, INSERT values, a response, or a
  // request hash. Quoted SQL is not executable; parameter names are tokens.
  const body = outsideQuotes(fn.body);
  const refusals = [...body.matchAll(/\b(?:if|elsif)\b([\s\S]*?)\bthen\b\s*(?:raise|return)\b/g)].map(
    (match) => match[1] ?? '',
  );
  const writes = body
    .split(';')
    .filter((statement) => /\b(?:update|delete\s+from)\b/.test(statement))
    .flatMap((statement) => {
      const where = statement.indexOf('where');
      return where < 0 ? [] : [statement.slice(where)];
    });
  const predicates = [...refusals, ...writes];
  return predicates.some((predicate) =>
    new RegExp(
      String.raw`\b${parameter}\b\s*(?:=|<>|!=|is\s+(?:not\s+)?distinct\s+from)|(?:=|<>|!=|is\s+(?:not\s+)?distinct\s+from)\s*${parameter}\b|\bany\s*\(\s*${parameter}\b`,
    ).test(predicate),
  );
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
    return carriesPremise(property.initializer, scope) && targets.some((fn) => sqlCompares(fn, parameter));
  });
}

function filteredWrite(call: ts.CallExpression, scope: Scope): boolean | undefined {
  if (!ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== 'from')
    return undefined;
  const { calls } = chainCalls(call);
  if (!calls.some(({ method }) => /^(?:update|delete)$/.test(method))) return undefined;
  return calls.some(
    ({ method, call: filter }) =>
      /^(?:eq|in|match)$/.test(method) &&
      filter.arguments.slice(method === 'match' ? 0 : 1).some((value) => carriesPremise(value, scope)),
  );
}

/** Actions whose parsed input does not reach a compared RPC argument or direct write filter. */
export function unguardedReviewedSetActions(
  files: readonly string[],
  host: SourceHost,
  functions: readonly DatabaseFunction[],
): string[] {
  const program = liveViewProgram(files, host);
  const checker = program.getTypeChecker();
  const findings: string[] = [];
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (
      !source ||
      !source.statements.some(
        (statement) =>
          ts.isExpressionStatement(statement) && stringValue(statement.expression) === 'use server',
      )
    )
      continue;
    for (const statement of source.statements) {
      const actions =
        ts.isFunctionDeclaration(statement) && statement.name
          ? [{ name: statement.name.text, fn: statement }]
          : ts.isVariableStatement(statement)
            ? statement.declarationList.declarations.flatMap((declaration) =>
                ts.isIdentifier(declaration.name) &&
                declaration.initializer &&
                (ts.isArrowFunction(declaration.initializer) ||
                  ts.isFunctionExpression(declaration.initializer))
                  ? [{ name: declaration.name.text, fn: declaration.initializer }]
                  : [],
              )
            : [];
      if (
        !ts.canHaveModifiers(statement) ||
        !ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
      )
        continue;
      for (const { name, fn } of actions) {
        if (!REVIEW_ACTION.test(name)) continue;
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
        if (writes.length === 0 || writes.some((guarded) => !guarded)) findings.push(`${file}::${name}`);
      }
    }
  }
  return findings.sort();
}
