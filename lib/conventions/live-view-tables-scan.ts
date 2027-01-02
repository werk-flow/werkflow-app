import ts from 'typescript';
import type { DatabaseFunction } from './database-functions';
import { fieldOnly, jobPages, subscriptionForRead, type JobAudience } from './live-job-pages';
import { LiveReadDependencies } from './live-read-dependencies';
import { liveRouteRoot, routeSubscriptions } from './live-route-subscriptions';
import { liveSubscriptionAt, liveSubscriptionSite } from './live-subscriptions';
import { liveOption, liveViewProgram } from './live-view-program';
import type { SourceHost } from './module-imports';
import { withoutInnerGroups } from './route-groups';

type LiveTableFinding = {
  role: JobAudience | undefined;
  file: string;
  line: number;
  hook: string;
  missing: string[];
  site: string;
};

// Keep the gap keys tied to the source read, even when it signals through another table.
function missingLiveSources(
  sources: ReadonlySet<string>,
  subscriptions: ReadonlySet<string>,
  role?: JobAudience,
): string[] {
  return [...sources]
    .filter((source) => {
      const event = subscriptionForRead(source, role);
      return !event || !subscriptions.has(event);
    })
    .sort();
}

function liveViewSources(program: ts.Program): ts.SourceFile[] {
  return program.getSourceFiles().filter((source) => /^(?:app|components|hooks)\//.test(source.fileName));
}

/** A tick renders no page, so a live view of the checklist steps names its visit to read the tick on Back. */
function stepViewsWithoutVisit(program: ts.Program): string[] {
  const sites: string[] = [];
  const visit = (node: ts.Node): void => {
    const view = ts.isCallExpression(node) && liveSubscriptionAt(program.getTypeChecker(), node);
    if (view && view.hook === 'useLiveView' && view.tables.has('job_instruction_items'))
      if (!liveOption(node.arguments[0], 'visitId')) sites.push(liveSubscriptionSite(node));
    ts.forEachChild(node, visit);
  };
  liveViewSources(program).forEach(visit);
  return sites;
}

function routeFindings(program: ts.Program, readers: LiveReadDependencies): LiveTableFinding[] {
  const findings: LiveTableFinding[] = [];
  for (const source of program.getSourceFiles()) {
    if (!/\/page\.tsx$/.test(source.fileName)) continue;
    const root = liveRouteRoot(source);
    if (!root) continue;
    for (const page of jobPages(source)) {
      const { role, hidden } = page;
      const coverage = routeSubscriptions(program, root, hidden);
      if (!coverage.refreshes && !role) continue;
      const tables = readers.tables(root, page);
      const missing = missingLiveSources(tables, coverage.tables, role);
      if (!missing.length) continue;
      findings.push({
        file: source.fileName,
        role,
        line: 1,
        hook: 'route',
        site: withoutInnerGroups(source.fileName),
        missing,
      });
    }
  }
  return findings;
}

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
  stepViewsWithoutVisit: () => string[];
} {
  const program = liveViewProgram(
    input.files.filter(
      (file) => /^(?:app|components|hooks)\//.test(file) || file === 'lib/data/background-reads.ts',
    ),
    input.host,
  );
  const readers = new LiveReadDependencies(
    program.getTypeChecker(),
    program,
    program.getSourceFile('lib/data/background-reads.ts'),
    input.published,
    input.functions,
  );
  function scan(file: string): LiveTableFinding[] {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`Missing live view source: ${file}`);
    const findings: LiveTableFinding[] = [];
    const sites = new Set<string>();
    source.forEachChild(function visit(node) {
      const view = liveSubscriptionAt(program.getTypeChecker(), node);
      if (view?.hook === 'useLiveView') {
        const site = liveSubscriptionSite(node);
        if (sites.has(site)) throw new Error(`${site}: give each live view a distinct variable binding`);
        sites.add(site);
        if (!view.read) throw new Error(`${file}: give useLiveView a statically traceable read`);
        const role =
          ts.isCallExpression(node) &&
          fieldOnly(program.getTypeChecker(), liveOption(node.arguments[0], 'enabled'))
            ? 'employee'
            : undefined;
        const missing = missingLiveSources(readers.tables(view.read), view.tables, role);
        if (missing.length)
          findings.push({
            file,
            role,
            site,
            line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
            hook: view.hook,
            missing,
          });
      }
      ts.forEachChild(node, visit);
    });
    return findings;
  }
  const scanRoutes = () => routeFindings(program, readers);
  return {
    scan,
    scanRoutes,
    stepViewsWithoutVisit: () => stepViewsWithoutVisit(program),
    scanAll: () =>
      liveViewSources(program)
        .flatMap((source) => scan(source.fileName))
        .concat(scanRoutes()),
  };
}
