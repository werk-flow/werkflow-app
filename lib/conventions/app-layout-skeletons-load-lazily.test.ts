// Rule test: the shared (app) layout's start-up carries no route's loading skeleton. Every role's
// cold start loads the layout's code, so a skeleton it imports statically brings its area's
// content modules to every person, and the bundler re-packs the layout's chunks whenever an
// area's routes change (werk-flow/werkflow-app#485: two office routes added a field cold-start
// request). The organization-switch overlay reaches each area's skeleton through `import()`.
// The registries in components/ui/ and components/shared/ are the shell's own parts and stay.
// check:changed scans {app,components,hooks,lib,packages}/**/*.{ts,tsx}
import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import {
  moduleSpecifierOf,
  repositorySources,
  resolveProductModule,
  type SourceHost,
} from './module-imports';
import { codeImportedFiles } from './module-specifier';
import { listProductSources, parseProductSource } from './product-sources';

const APP_LAYOUT = 'app/(app)/layout.tsx';
const SHELL_PARTS = ['components/ui/', 'components/shared/'];

test('only the app layout imports the user profile provider', () => {
  const importers = listProductSources(['app', 'components', 'hooks', 'lib']).filter((file) => {
    if (file.includes('/fixtures/')) return false;
    const text = repositorySources(file);
    return (
      text?.includes('user-profile-provider') &&
      codeImportedFiles(file, text).includes('components/user/user-profile-provider.tsx')
    );
  });
  expect(
    importers,
    'Keeping the provider apart from its readers saves one script on every app route.',
  ).toEqual([APP_LAYOUT]);
});

/**
 * Whether a declaration brings no code: `import type`, `export type`, or named bindings that are
 * all inline `type` ones. A side-effect import (`import './x'`) has no clause and loads code.
 */
function typeOnly(statement: ts.Statement): boolean {
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    if (!clause) return false;
    if (clause.isTypeOnly) return true;
    const bindings = clause.namedBindings;
    return (
      clause.name === undefined &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      bindings.elements.length > 0 &&
      bindings.elements.every((element) => element.isTypeOnly)
    );
  }
  if (ts.isExportDeclaration(statement)) {
    if (statement.isTypeOnly) return true;
    const clause = statement.exportClause;
    return (
      clause !== undefined &&
      ts.isNamedExports(clause) &&
      clause.elements.length > 0 &&
      clause.elements.every((element) => element.isTypeOnly)
    );
  }
  return false;
}

/** The product modules a module imports or re-exports statically; type-only imports leave no code. */
function staticImports(file: string, host: SourceHost): string[] {
  const text = host(file);
  if (text === null) return [];
  return parseProductSource(file, text).statements.flatMap((statement) => {
    if (typeOnly(statement)) return [];
    const specifier = moduleSpecifierOf(statement);
    const target = specifier === null ? null : resolveProductModule(file, specifier, host);
    return target === null ? [] : [target];
  });
}

/** The product modules a module re-exports with code; a barrel's skeletons count as its own. */
function reExports(file: string, host: SourceHost): string[] {
  const text = host(file);
  if (text === null) return [];
  return parseProductSource(file, text).statements.flatMap((statement) => {
    if (!ts.isExportDeclaration(statement) || typeOnly(statement)) return [];
    const specifier = moduleSpecifierOf(statement);
    const target = specifier === null ? null : resolveProductModule(file, specifier, host);
    return target === null ? [] : [target];
  });
}

const outsideShell = (file: string): boolean => !SHELL_PARTS.some((part) => file.startsWith(part));

/**
 * The route skeleton modules: each `loading.tsx` itself, which can draw its skeleton inline, the
 * modules it imports apart from the shell's shared parts, and whatever those re-export, so a
 * skeleton imported through a barrel is found where it lives.
 */
function routeSkeletonModules(loadingFiles: readonly string[], host: SourceHost): Set<string> {
  const modules = new Set<string>(loadingFiles);
  const queue = loadingFiles.flatMap((file) => staticImports(file, host)).filter(outsideShell);
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (modules.has(next)) continue;
    modules.add(next);
    queue.push(...reExports(next, host).filter(outsideShell));
  }
  return modules;
}

/** Every static import a module's code reaches, as importer and target. */
function staticEdges(start: string, host: SourceHost): [string, string][] {
  const seen = new Set<string>([start]);
  const queue = [start];
  const edges: [string, string][] = [];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const target of staticImports(file, host)) {
      edges.push([file, target]);
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
    }
  }
  return edges;
}

/** Each route skeleton the layout reaches through static imports, as importer and skeleton. */
function staticallyReachedSkeletons(
  layout: string,
  loadingFiles: readonly string[],
  host: SourceHost,
): string[] {
  const skeletons = routeSkeletonModules(loadingFiles, host);
  return staticEdges(layout, host).flatMap(([file, target]) =>
    skeletons.has(target) ? [`${file} -> ${target}`] : [],
  );
}

// An assigned employee sees no material on a project, and every worker's job list prefetches this page's code.
test("an employee's project page and its loading view reach no material list", () => {
  const edges = [
    'components/auftraege/project-detail/project-detail-content.tsx',
    'app/(app)/auftraege/projekt/[projectNumber]/(page)/loading.tsx',
  ].flatMap((page) => staticEdges(page, repositorySources));
  // The count alone proves that the walk read the page.
  const material = edges
    .map(([, target]) => target)
    .filter((file) => file.startsWith('components/inventar/'));
  expect(material).toEqual(['components/inventar/material-line-count.ts']);
});

// Personnel settings is a list page, so its own loading view brings the list frame into the settings layout.
test('the knowledge settings loading and error views load no list toolbar or search controls', () => {
  const listModules = new Set([
    'components/shared/list-page-frame.tsx',
    'components/shared/list-toolbar.tsx',
    'components/ui/search-input.tsx',
  ]);
  const views = [
    'components/loading-states/ki-memory-skeleton.tsx',
    'components/settings/settings-load-error.tsx',
  ];
  const edges = views.flatMap((view) => staticEdges(view, repositorySources));
  // Both edges prove that the walk read the files.
  expect(edges).toContainEqual([
    'components/loading-states/ki-memory-skeleton.tsx',
    'components/settings/ki-organization-memory-frame.tsx',
  ]);
  expect(edges).toContainEqual([
    'components/settings/settings-load-error.tsx',
    'components/settings/ki-organization-memory-frame.tsx',
  ]);
  expect(edges.filter(([, target]) => listModules.has(target))).toEqual([]);
});

describe('the (app) layout loads route skeletons lazily', () => {
  test("the layout's static imports reach no route's loading skeleton", () => {
    const loadingFiles = listProductSources(['app']).filter((file) =>
      /^app\/\(app\)\/(.+\/)?loading\.tsx$/.test(file),
    );
    expect(loadingFiles.length).toBeGreaterThan(0);
    expect(staticallyReachedSkeletons(APP_LAYOUT, loadingFiles, repositorySources)).toEqual([]);
  });

  const files: Record<string, string> = {
    'app/(app)/area/loading.tsx': [
      "import { AreaSkeleton } from '@/components/loading-states/area-skeleton';",
      "import { Skeleton } from '@/components/ui/skeleton';",
      "import { PageShell } from '@/components/shared/page-shell';",
    ].join('\n'),
    'components/loading-states/area-skeleton.tsx': 'export function AreaSkeleton() {}',
    'components/ui/skeleton.tsx': 'export function Skeleton() {}',
    'components/shared/page-shell.tsx': 'export function PageShell() {}',
    'components/shell-static.tsx': "export { AreaSkeleton } from './loading-states/area-skeleton';",
    'components/shell-lazy.tsx':
      "export const load = () => import('@/components/loading-states/area-skeleton');",
    'components/shell-type.tsx':
      "import type { AreaSkeleton } from '@/components/loading-states/area-skeleton';",
    'components/shell-inline-type.tsx': [
      "import { type AreaSkeleton } from '@/components/loading-states/area-skeleton';",
      "export { type AreaSkeleton as Shape } from '@/components/loading-states/area-skeleton';",
    ].join('\n'),
    'app/(app)/barrel/loading.tsx': "import { BarrelSkeleton } from '@/components/loading-states';",
    'components/loading-states/index.ts': "export { BarrelSkeleton } from './barrel-skeleton';",
    'components/loading-states/barrel-skeleton.tsx': 'export function BarrelSkeleton() {}',
    'app/(app)/barrel-layout.tsx':
      "import { BarrelSkeleton } from '@/components/loading-states/barrel-skeleton';",
    'app/(app)/inline-layout.tsx': "import Loading from './area/loading';",
    'app/(app)/static-layout.tsx': [
      "import { Skeleton } from '@/components/ui/skeleton';",
      "import { AreaSkeleton } from '@/components/shell-static';",
    ].join('\n'),
    'app/(app)/lazy-layout.tsx': [
      "import { PageShell } from '@/components/shared/page-shell';",
      "import { load } from '@/components/shell-lazy';",
      "import '@/components/shell-type';",
      "import '@/components/shell-inline-type';",
    ].join('\n'),
  };
  const host: SourceHost = (file) => files[file] ?? null;

  test('probes: a skeleton re-exported through the shell is reported; lazy, type-only (inline too) and shared parts are not', () => {
    const loading = ['app/(app)/area/loading.tsx'];
    expect(staticallyReachedSkeletons('app/(app)/static-layout.tsx', loading, host)).toEqual([
      'components/shell-static.tsx -> components/loading-states/area-skeleton.tsx',
    ]);
    expect(staticallyReachedSkeletons('app/(app)/lazy-layout.tsx', loading, host)).toEqual([]);
  });

  test('probes: a loading.tsx itself, and a skeleton its barrel re-exports, are route skeletons', () => {
    expect(
      staticallyReachedSkeletons('app/(app)/inline-layout.tsx', ['app/(app)/area/loading.tsx'], host),
    ).toEqual([
      'app/(app)/inline-layout.tsx -> app/(app)/area/loading.tsx',
      'app/(app)/area/loading.tsx -> components/loading-states/area-skeleton.tsx',
    ]);
    expect(
      staticallyReachedSkeletons('app/(app)/barrel-layout.tsx', ['app/(app)/barrel/loading.tsx'], host),
    ).toEqual(['app/(app)/barrel-layout.tsx -> components/loading-states/barrel-skeleton.tsx']);
  });
});

// A route's loading page loads its scripts beside the page's own, not instead of them: with the record's menu
// and the fact editors in it, opening an invoice loaded two scripts more.
test("an invoice's loading page brings neither the record's menu nor an editor or dialog", () => {
  const reached = staticEdges('components/rechnungen/invoices-skeleton.tsx', repositorySources).map(
    ([, target]) => target,
  );
  expect(reached).toContain('components/shared/record-page-frame.tsx');
  for (const part of ['shared/record-page', 'shared/metadata-section', 'ui/dropdown-menu', 'ui/dialog'])
    expect(reached).not.toContain(`components/${part}.tsx`);
});

test('ordinary records leave the comparison script to the page that needs it', () => {
  const reached = staticEdges('components/shared/record-page.tsx', repositorySources);
  expect(reached.filter(([, target]) => target === 'components/shared/comparison-facts.tsx')).toEqual([]);
});

test('the job list loads its filter controls only on demand', () => {
  const edges = ['layout', 'page'].flatMap((entry) =>
    staticEdges(`app/(app)/auftraege/(page)/${entry}.tsx`, repositorySources),
  );
  expect(edges.map(([, target]) => target)).toContain('components/auftraege/list/use-job-list-filters.tsx');
  expect(
    edges.filter(([, target]) =>
      /^components\/ui\/(date-picker|searchable-select|radio-group)\.tsx$/.test(target),
    ),
  ).toEqual([]);
});
