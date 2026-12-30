// check:changed scans packages/database-types/database.types.ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { repositoryRoot } from './product-sources';

// The query-builder walk that the convention scans share: which calls a
// `.from(...)` chain receives, including a builder variable continued later in
// the same function, and which tables carry `organization_id`.

export type ChainCall = { method: string; call: ts.CallExpression };

export function stringValue(node: ts.Node | undefined): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

/** Unwraps `(x)`, `x as T`, `x satisfies T`, `await x` and `x!`. */
export function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isAwaitExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

export function enclosingFunction(node: ts.Node): ts.Node | undefined {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isFunctionLike(current)) return current;
  }
  return undefined;
}

/** Every expression a function body returns; those of a function nested in it are not its own. */
export function returnedExpressions(body: ts.ConciseBody): ts.Expression[] {
  if (!ts.isBlock(body)) return [body];
  const returned: ts.Expression[] = [];
  ts.forEachChild(body, function visit(node) {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) returned.push(node.expression);
    ts.forEachChild(node, visit);
  });
  return returned;
}

/** The variable initializer that `name` refers to inside `scope`, when it is a const or let binding. */
export function bindingInitializer(scope: ts.Node, name: string): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  ts.forEachChild(scope, function visit(node) {
    if (found) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer
    ) {
      found = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  });
  return found;
}

/** Calls applied to the builder that `start` begins, outermost last, and the expression the chain ends in. */
export function chainCalls(start: ts.Expression): { calls: ChainCall[]; top: ts.Expression } {
  const calls: ChainCall[] = [];
  let current: ts.Expression = start;
  for (;;) {
    const parent = current.parent;
    if (parent && ts.isPropertyAccessExpression(parent) && parent.expression === current) {
      const call = parent.parent;
      if (call && ts.isCallExpression(call) && call.expression === parent) {
        calls.push({ method: parent.name.text, call });
        current = call;
        continue;
      }
    }
    if (
      parent &&
      (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isNonNullExpression(parent))
    ) {
      current = parent;
      continue;
    }
    return { calls, top: current };
  }
}

/** The binding identifier of a builder chain, including reassignment. */
function boundIdentifier(top: ts.Expression): ts.Identifier | undefined {
  const parent = top.parent;
  if (
    parent &&
    ts.isVariableDeclaration(parent) &&
    parent.initializer === top &&
    ts.isIdentifier(parent.name)
  )
    return parent.name;
  if (
    parent &&
    ts.isBinaryExpression(parent) &&
    parent.right === top &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(parent.left)
  )
    return parent.left;
  return undefined;
}

/** The identifier a chain's end is bound to: `let query = …` or `query = …`. */
export function boundName(top: ts.Expression): string | undefined {
  return boundIdentifier(top)?.text;
}

/** Builder continuations; a source program can supply its checker to distinguish shadowed bindings. */
export function continuationCalls(top: ts.Expression, checker?: ts.TypeChecker): ChainCall[] {
  const binding = boundIdentifier(top);
  if (!binding) return [];
  const symbol = checker?.getSymbolAtLocation(binding);
  const declaration = symbol?.valueDeclaration;
  // Mutable bindings can name several executed builders. Their filters must
  // stay inline with each mutation; syntax-only callers keep their old walk.
  if (
    checker &&
    (!declaration ||
      !ts.isVariableDeclaration(declaration) ||
      (declaration.parent.flags & ts.NodeFlags.Const) === 0)
  )
    return [];
  const scope = enclosingFunction(top) ?? top.getSourceFile();
  const calls: ChainCall[] = [];
  ts.forEachChild(scope, function visit(node) {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === binding.text &&
      (!checker || checker.getSymbolAtLocation(node.expression) === symbol) &&
      node.parent &&
      ts.isCallExpression(node.parent) &&
      node.parent.expression === node
    ) {
      calls.push({ method: node.name.text, call: node.parent });
      calls.push(...chainCalls(node.parent).calls);
    }
    ts.forEachChild(node, visit);
  });
  return calls;
}

const ORGANIZATION_ARGUMENTS = ['p_organization_id', 'p_org_id', 'organization_id', 'org_id'];

/** The members of a union type node, or the node itself; none for a missing node. */
function unionMembers(type: ts.TypeNode | undefined): readonly ts.TypeNode[] {
  if (!type) return [];
  const inner = ts.isParenthesizedTypeNode(type) ? type.type : type;
  return ts.isUnionTypeNode(inner) ? inner.types.flatMap(unionMembers) : [inner];
}

function generatedTypes(): ts.SourceFile {
  const file = 'packages/database-types/database.types.ts';
  return ts.createSourceFile(
    file,
    readFileSync(resolve(repositoryRoot, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
}

/** The members of `Database['public'][group]` in the generated types. */
function publicMembers(source: ts.SourceFile, group: 'Functions' | 'Tables'): readonly ts.TypeElement[] {
  let declared: ts.TypeNode | undefined;
  ts.forEachChild(source, function visit(node) {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === 'Database') {
      declared = literalMember(literalMember(node.type, 'public', source), group, source);
      return;
    }
    ts.forEachChild(node, visit);
  });
  return declared && ts.isTypeLiteralNode(declared) ? declared.members : [];
}

/** The `Database['public']['Functions']` entries of the generated types, each with its name. */
function publicFunctions(source: ts.SourceFile): { name: string; variants: readonly ts.TypeNode[] }[] {
  return publicMembers(source, 'Functions').map((entry) => ({
    name: memberName(entry, source),
    variants: unionMembers(ts.isPropertySignature(entry) ? entry.type : undefined),
  }));
}

/** Every table of the public schema, also one without `organization_id`. */
export function publicTables(): string[] {
  const source = generatedTypes();
  return publicMembers(source, 'Tables').map((table) => memberName(table, source));
}

/** A type member's name without quotes. */
function memberName(member: ts.TypeElement, source: ts.SourceFile): string {
  return member.name?.getText(source).replace(/['"]/g, '') ?? '';
}

/** A property of a type literal by name. */
function literalMember(
  type: ts.TypeNode | undefined,
  name: string,
  source: ts.SourceFile,
): ts.TypeNode | undefined {
  if (!type || !ts.isTypeLiteralNode(type)) return undefined;
  const member = type.members.find((candidate) => memberName(candidate, source) === name);
  return member && ts.isPropertySignature(member) ? member.type : undefined;
}

/**
 * Every function of the public schema, mapped to the name of its organization
 * argument, or to null when no overload takes one. An overloaded function is
 * generated as a union of whole `{ Args; Returns }` variants, and its `Args`
 * may itself be a union; every variant counts.
 */
export function functionOrganizationArguments(
  source: ts.SourceFile = generatedTypes(),
): Map<string, string | null> {
  const functions = new Map<string, string | null>();
  for (const { name, variants } of publicFunctions(source)) {
    const overloads = variants.flatMap((variant) => unionMembers(literalMember(variant, 'Args', source)));
    const names = overloads.flatMap((overload) =>
      ts.isTypeLiteralNode(overload) ? overload.members.map((member) => memberName(member, source)) : [],
    );
    functions.set(name, ORGANIZATION_ARGUMENTS.find((argument) => names.includes(argument)) ?? null);
  }
  return functions;
}

/**
 * Functions of the public schema whose generated `Returns` is an array in any
 * overload: a set-returning function, which PostgREST caps at its row limit
 * as silently as a table read.
 */
export function setReturningFunctions(source: ts.SourceFile = generatedTypes()): Set<string> {
  return new Set(
    publicFunctions(source)
      .filter(({ variants }) =>
        variants.some((variant) => {
          const returns = literalMember(variant, 'Returns', source);
          return returns !== undefined && ts.isArrayTypeNode(returns);
        }),
      )
      .map(({ name }) => name),
  );
}

/** Tables and views of the public schema whose rows belong to an organization. */
export function organizationTables(): Set<string> {
  const source = generatedTypes();
  const memberType = (
    members: ts.NodeArray<ts.TypeElement>,
    name: string,
  ): ts.TypeLiteralNode | undefined => {
    for (const member of members) {
      if (
        ts.isPropertySignature(member) &&
        memberName(member, source) === name &&
        member.type &&
        ts.isTypeLiteralNode(member.type)
      ) {
        return member.type;
      }
    }
    return undefined;
  };
  const tables = new Set<string>();
  ts.forEachChild(source, function visit(node) {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === 'Database' && ts.isTypeLiteralNode(node.type)) {
      const publicSchema = memberType(node.type.members, 'public');
      if (!publicSchema) return;
      for (const group of ['Tables', 'Views']) {
        const relations = memberType(publicSchema.members, group);
        for (const relation of relations?.members ?? []) {
          if (!ts.isPropertySignature(relation) || !relation.type || !ts.isTypeLiteralNode(relation.type))
            continue;
          const row = memberType(relation.type.members, 'Row');
          if (
            row?.members.some(
              (member) => ts.isPropertySignature(member) && memberName(member, source) === 'organization_id',
            )
          )
            tables.add(memberName(relation, source));
        }
      }
    }
    ts.forEachChild(node, visit);
  });
  // The Realtime filter column on global profiles is constrained to NULL.
  tables.delete('profiles');
  return tables;
}
