import ts from 'typescript';
import type { DatabaseFunction } from './database-functions';
import { liveBindingValue, liveExpression, liveOption, liveValueDeclaration } from './live-view-program';
import { stringValue, unwrap } from './query-chains';
import { jobPageShows, type LivePage } from './live-job-pages';
import { LiveReadArguments } from './live-read-arguments';

type ReadArguments = Array<{ identifier: ts.Identifier; declaration: ts.Declaration }>;
type ReadEdges = { tables: Set<string>; calls: Set<ts.Node>; parameters: ReadArguments };

export class LiveReadDependencies {
  private readonly sql = new Map<string, DatabaseFunction[]>();
  private readonly sqlCache = new Map<string, Set<string>>();
  private readonly readCache = new Map<ts.Node, ReadEdges>();
  private readonly serverCache = new Map<ts.Node, ReadEdges>();
  private readonly published: Set<string>;
  private readonly reads: ts.Expression | undefined;
  private readonly arguments: LiveReadArguments;

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly program: ts.Program,
    registry: ts.SourceFile | undefined,
    published: readonly string[],
    functions: readonly DatabaseFunction[],
  ) {
    this.published = new Set(published);
    this.arguments = new LiveReadArguments(program, checker);
    for (const fn of functions) this.sql.set(fn.name, [...(this.sql.get(fn.name) ?? []), fn]);
    let reads: ts.Expression | undefined;
    registry?.forEachChild(function visit(node) {
      if (ts.isVariableDeclaration(node) && node.name.getText() === 'BACKGROUND_READS')
        reads = node.initializer;
      ts.forEachChild(node, visit);
    });
    this.reads = reads ? unwrap(reads) : undefined;
  }

  private sqlTables(name: string, tables: Set<string>, visited = new Set<string>()): void {
    if (visited.has(name)) return;
    visited.add(name);
    for (const fn of this.sql.get(name) ?? []) {
      for (const match of fn.body.matchAll(/\b(?:from|join)\s+(?:public\.)?([a-z_][a-z_0-9]*)/g)) {
        if (match[1] && this.published.has(match[1])) tables.add(match[1]);
        // Nachtrag ledgers stay unpublished. Every decision caller touches its Nachweis,
        // which also reaches field readers without granting them the office billing signal.
        if (match[1] && ['order_change_lines', 'order_extra_rate_agreements'].includes(match[1]))
          tables.add('work_artifacts');
      }
      for (const match of fn.body.matchAll(/\b((?:public|app_private)\.[a-z_][a-z_0-9]*)\s*\(/g)) {
        if (match[1]) this.sqlTables(match[1], tables, visited);
      }
    }
  }

  private query(node: ts.CallExpression, tables: Set<string>): void {
    if (!ts.isPropertyAccessExpression(node.expression)) return;
    const method = node.expression.name.text;
    const value = stringValue(liveExpression(this.checker, node.arguments[0]));
    if (method === 'from' && value && this.published.has(value)) tables.add(value);
    if (method === 'select' && value) {
      for (const match of value.matchAll(/\b([a-z_][a-z_0-9]*)(?:![a-z_0-9]+)*\s*\(/g)) {
        if (match[1] && this.published.has(match[1])) tables.add(match[1]);
      }
    }
    if (method === 'rpc' && value) {
      let dependencies = this.sqlCache.get(value);
      if (!dependencies) {
        dependencies = new Set();
        this.sqlTables(`public.${value}`, dependencies);
        this.sqlCache.set(value, dependencies);
      }
      for (const table of dependencies) tables.add(table);
    }
  }

  private backgroundReader(node: ts.CallExpression): ts.Node | undefined {
    if (liveCalleeName(this.checker, node.expression) === 'fetch') {
      // Supabase's HTTP transport has no application GET handler. Its queries are inspected at .from/.rpc.
      if (node.getSourceFile().fileName.startsWith('lib/supabase/')) return undefined;
      const address = node.arguments[0];
      const prefix = address && ts.isTemplateExpression(address) ? address.head.text : stringValue(address);
      if (!prefix)
        throw new Error(`${node.getSourceFile().fileName}: use a traceable URL for a live GET read`);
      if (!prefix.startsWith('/api/')) return undefined;
      const path = prefix.split('?')[0];
      const route = this.program.getSourceFile(`app${path}/route.ts`);
      const handler = route?.statements.find(
        (statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'GET',
      );
      if (!handler) throw new Error(`Missing live GET handler: ${path}`);
      return handler;
    }
    if (liveCalleeName(this.checker, node.expression) !== 'readInBackground') return undefined;
    const kind = stringValue(node.arguments[0]);
    if (!kind)
      throw new Error(
        `${node.getSourceFile().fileName}: use a literal background-read kind so its live tables can be checked`,
      );
    const entry = liveOption(this.reads, kind);
    if (!entry || !ts.isCallExpression(entry) || !entry.arguments[1])
      throw new Error(`Missing background reader: ${kind}`);
    return entry.arguments[1];
  }

  private direct(root: ts.Node, serverOnly: boolean, hidden?: ReadonlySet<ts.Node>): ReadEdges {
    // Only the split page itself has different edges for each audience.
    const cache =
      hidden && root.getSourceFile().fileName.endsWith('/page.tsx')
        ? undefined
        : serverOnly
          ? this.serverCache
          : this.readCache;
    const cached = cache?.get(root);
    if (cached) return cached;
    const tables = new Set<string>();
    const calls = new Set<ts.Node>();
    const parameters: ReadArguments = [];
    const follow = (node: ts.Node): void => {
      if (hidden?.has(node) || ts.isTypeNode(node)) return;
      const source = node.getSourceFile();
      if (
        serverOnly &&
        source.statements.some(
          (s) => ts.isExpressionStatement(s) && stringValue(s.expression) === 'use client',
        )
      )
        return;
      if (ts.isCallExpression(node)) {
        const reader = this.backgroundReader(node);
        if (reader) {
          calls.add(reader);
          return;
        }
        this.query(node, tables);
      }
      if (ts.isIdentifier(node) && isReadReference(node)) {
        const declaration = liveValueDeclaration(this.checker, node);
        if (declaration && declaration !== node.parent) {
          if (ts.isParameter(declaration) || ts.isBindingElement(declaration))
            parameters.push({ identifier: node, declaration });
          if (ts.isFunctionDeclaration(declaration) && declaration.body) calls.add(declaration.body);
          const bound = liveBindingValue(this.checker, declaration);
          if (bound) calls.add(bound);
        }
      }
      ts.forEachChild(node, follow);
    };
    follow(root);
    const result = { tables, calls, parameters };
    cache?.set(root, result);
    return result;
  }

  tables(root: ts.Node, page?: LivePage): Set<string> {
    const tables = new Set<string>();
    const seen = new Set<ts.Node>();
    const visit = (node: ts.Node): void => {
      if (seen.has(node)) return;
      seen.add(node);
      const direct = this.direct(node, !!page, page?.hidden);
      for (const table of direct.tables) {
        if (!page?.role || jobPageShows(page.role, table, node.getSourceFile().fileName)) tables.add(table);
      }
      for (const call of direct.calls) visit(call);
      for (const parameter of direct.parameters) {
        for (const argument of this.arguments.values(parameter.identifier, parameter.declaration, root))
          visit(argument);
      }
    };
    visit(root);
    return tables;
  }
}

/** A call's original name, including renamed imports. */
export function liveCalleeName(checker: ts.TypeChecker, expression: ts.Expression): string {
  const declaration = liveValueDeclaration(checker, expression);
  const name = declaration ? ts.getNameOfDeclaration(declaration) : undefined;
  return name && ts.isIdentifier(name) ? name.text : expression.getText();
}

function isReadReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if ('name' in parent && parent.name === node) return false;
  return !ts.isImportSpecifier(parent) && !ts.isExportSpecifier(parent);
}
