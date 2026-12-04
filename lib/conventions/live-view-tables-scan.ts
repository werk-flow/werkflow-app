import ts from 'typescript';
import type { DatabaseFunction } from './database-functions';
import { LiveReadDependencies, liveCalleeName } from './live-read-dependencies';
import { subscriptionTables } from './live-table-values';
import { liveOption, liveValueDeclaration, liveViewProgram } from './live-view-program';
import type { SourceHost } from './module-imports';

type LiveTableFinding = { file: string; line: number; hook: string; missing: string[]; site: string };
type Subscription = { node: ts.Node; hook: string; tables: Set<string>; read: ts.Expression | undefined };

/** Tier 2 dependency probe. It reads source only, never the database. */
export function liveTableProbe(input: {
  files: readonly string[];
  host: SourceHost;
  published: readonly string[];
  functions: readonly DatabaseFunction[];
}): {
  scan: (file: string) => LiveTableFinding[];
  scanRoutes: () => LiveTableFinding[];
  scanAll: () => LiveTableFinding[];
} {
  const program = liveViewProgram(
    input.files.filter(
      (file) => /^(?:app|components|hooks)\//.test(file) || file === 'lib/data/background-reads.ts',
    ),
    input.host,
  );
  const checker = program.getTypeChecker();
  const readers = new LiveReadDependencies(
    checker,
    program,
    program.getSourceFile('lib/data/background-reads.ts'),
    input.published,
    input.functions,
  );
  const subscriptions = new Map<string, Subscription[]>();
  const views = (file: string): Subscription[] => {
    const cached = subscriptions.get(file);
    if (cached) return cached;
    const found = subscriptionsIn(program, checker, file);
    subscriptions.set(file, found);
    return found;
  };
  function scan(file: string): LiveTableFinding[] {
    return views(file).flatMap((view, index) => {
      if (view.hook !== 'useLiveView') return [];
      if (!view.read) throw new Error(`${file}: give useLiveView a statically traceable read`);
      const missing = [...readers.tables(view.read)].filter((table) => !view.tables.has(table)).sort();
      return missing.length
        ? [
            {
              file,
              line: view.node.getSourceFile().getLineAndCharacterOfPosition(view.node.getStart()).line + 1,
              hook: view.hook,
              site: `${file}::${index}`,
              missing,
            },
          ]
        : [];
    });
  }
  const scanRoutes = (): LiveTableFinding[] => routeFindings(program, checker, readers, views);
  return {
    scan,
    scanRoutes,
    scanAll: () =>
      program
        .getSourceFiles()
        .filter((source) => /^(?:app|components|hooks)\//.test(source.fileName))
        .flatMap((source) => scan(source.fileName))
        .concat(scanRoutes()),
  };
}

/** All route-refresh listeners on a page share its server render. */
function routeFindings(
  program: ts.Program,
  checker: ts.TypeChecker,
  readers: LiveReadDependencies,
  views: (file: string) => Subscription[],
): LiveTableFinding[] {
  function importsOf(file: string, seen = new Set<string>()): Set<string> {
    if (seen.has(file)) return seen;
    seen.add(file);
    const source = program.getSourceFile(file);
    for (const statement of source?.statements ?? []) {
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      if (
        !clause?.name &&
        bindings &&
        ts.isNamedImports(bindings) &&
        bindings.elements.length > 0 &&
        bindings.elements.every((element) => element.isTypeOnly)
      )
        continue;
      const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier);
      for (const declaration of symbol?.declarations ?? []) {
        if (ts.isSourceFile(declaration)) importsOf(declaration.fileName, seen);
      }
    }
    return seen;
  }
  const findings: LiveTableFinding[] = [];
  for (const source of program.getSourceFiles()) {
    if (!/\/page\.tsx$/.test(source.fileName)) continue;
    const listed = new Set<string>();
    let refreshes = false;
    for (const file of importsOf(source.fileName)) {
      if (!/^(?:app|components|hooks)\//.test(file)) continue;
      for (const view of views(file)) {
        // Client reads own their data, so only route-refresh listeners cover server props.
        if (view.hook === 'useLiveView') continue;
        refreshes = true;
        for (const table of view.tables) listed.add(table);
      }
    }
    if (!refreshes) continue;
    const missing = [...readers.tables(source, true)].filter((table) => !listed.has(table)).sort();
    if (missing.length)
      findings.push({ file: source.fileName, line: 1, hook: 'route', site: source.fileName, missing });
  }
  return findings;
}

function subscriptionsIn(program: ts.Program, checker: ts.TypeChecker, file: string): Subscription[] {
  const source = program.getSourceFile(file);
  if (!source) throw new Error(`Missing live view source: ${file}`);
  const found: Subscription[] = [];
  source.forEachChild(function visit(node) {
    if (ts.isCallExpression(node) && file !== 'components/shared/live-route-refresh.tsx') {
      const hook = liveCalleeName(checker, node.expression);
      if (hook === 'useLiveView' || hook === 'useRealtimeRouterRefresh') {
        found.push({
          node,
          hook,
          tables: subscriptionTables(checker, liveOption(node.arguments[0], 'tables')),
          read: liveOption(node.arguments[0], 'read'),
        });
      }
    }
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const declaration = liveValueDeclaration(checker, node.tagName);
      if (declaration?.getSourceFile().fileName === 'components/shared/live-route-refresh.tsx') {
        const tables = node.attributes.properties.find(
          (p) => ts.isJsxAttribute(p) && p.name.getText() === 'tables',
        );
        const expression =
          tables && ts.isJsxAttribute(tables) && tables.initializer && ts.isJsxExpression(tables.initializer)
            ? tables.initializer.expression
            : undefined;
        found.push({
          node,
          hook: 'LiveRouteRefresh',
          tables: subscriptionTables(checker, expression),
          read: undefined,
        });
      }
    }
    ts.forEachChild(node, visit);
  });
  return found;
}
