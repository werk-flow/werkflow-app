// check:changed scans app/**/{page,loading}.tsx
import { expect, mock, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Check } from 'lucide-react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ownSkeletonOf } from './page-skeletons';

// Loading canon (werkflow-design skill): every page ships a skeleton that mirrors it, in a
// `loading.tsx` in its own folder or as the fallback of its own outermost Suspense. Without one, a
// page inherits the nearest ancestor's skeleton and shows another page's layout while it loads (the
// four handover routes and ten settings subpages, 2026-10-01). The screens outside the app shell
// count too: sign-in shared one card skeleton for five forms and onboarding one block for four
// screens (UI audit of 2026-10-15). API routes render no page.

const appRoot = resolve(import.meta.dir, '../../app');

// Pages that only redirect never render, so they have nothing to mirror.
const REDIRECT_ONLY_PAGES: readonly string[] = ['(app)/service/page.tsx', 'page.tsx'];

const routeFiles = (fileName: string): string[] =>
  readdirSync(appRoot, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => !name.startsWith('api/'))
    .filter((name) => name === fileName || name.endsWith(`/${fileName}`));

const pages = routeFiles('page.tsx');

const loadingFiles = routeFiles('loading.tsx');

/** The pages that show their own skeleton, with the component and the module it comes from. */
const ownSkeletons = pages.flatMap((page) => {
  const skeleton = ownSkeletonOf(page, readFileSync(resolve(appRoot, page), 'utf8'));
  return skeleton ? [{ page, ...skeleton }] : [];
});

test('every page, inside the app shell and outside it, has a skeleton of its own', () => {
  const missing = pages.filter(
    (page) =>
      !REDIRECT_ONLY_PAGES.includes(page) &&
      !loadingFiles.includes(`${dirname(page)}/loading.tsx`) &&
      !ownSkeletons.some((skeleton) => skeleton.page === page),
  );
  expect(missing).toEqual([]);
});

// A segment's loading.tsx wraps every route below it. While a child route's own segment is not there
// yet, the person sees the parent's skeleton first and the child's after it: the Übergabe opened on
// the job page's columns (werk-flow/werkflow-app#1054). Two ways out:
// - The page shows its own skeleton. Every navigation to it then carries the skeleton's markup, about
//   9 kB for a job, so this fits a page that few journeys open or whose skeleton is small.
// - The child routes move into a route group beside the page, as `auftraege/(uebergabe)` does. The
//   group is one more router level, 20 to 32 rendered components, and only the child pages pay it.
/** Each loading.tsx folder whose boundary also covers another page. */
function coveringFolders(loading: readonly string[], allPages: readonly string[]): string[] {
  const pageFolders = allPages.map((page) => dirname(page));
  return loading
    .map((file) => dirname(file))
    .filter((folder) => pageFolders.some((other) => other.startsWith(`${folder}/`)))
    .sort();
}

// The areas that still wait for their move (werk-flow/werkflow-planning#858). Entries only leave.
const COVERING_LOADING_FOLDERS: readonly string[] = [
  '(app)/anfragen',
  '(app)/angebote',
  '(app)/einstellungen',
  '(app)/einstellungen/organisation',
  '(app)/inventar',
  '(app)/ki',
  '(app)/kunden',
  '(app)/mitarbeiter',
  '(app)/rechnungen',
  '(app)/service/anlagen',
  '(app)/service/faelle',
  '(app)/service/wartung',
  '(app)/zeiterfassung',
  '(app)/zeiterfassung/perioden',
  '(support)/support',
  'upgrade',
];

test('no loading.tsx covers another page', () => {
  expect(coveringFolders(loadingFiles, pages)).toEqual([...COVERING_LOADING_FOLDERS]);
});

test('the boundary check reports a parent route, and the page check only a page that shows its skeleton at once', () => {
  const below = ['x/[id]/page.tsx', 'x/[id]/child/page.tsx', 'x/[idea]/page.tsx'];
  expect(coveringFolders(['x/[id]/loading.tsx', 'x/[id]/child/loading.tsx'], below)).toEqual(['x/[id]']);
  expect(coveringFolders(['x/[id]/child/loading.tsx', 'x/[idea]/loading.tsx'], below)).toEqual([]);

  const page = (head: string, fallback: string): string =>
    `import { XSkeleton } from '@/x';\n${head} X() { return (<Suspense fallback={${fallback}}><Data /></Suspense>); }`;
  const skeletonOf = (head: string, fallback: string) => ownSkeletonOf('page.tsx', page(head, fallback));
  expect(skeletonOf('export default function', '<XSkeleton />')).toEqual({
    component: 'XSkeleton',
    specifier: '@/x',
  });
  expect(skeletonOf('export default async function', '<XSkeleton />')).toBeNull();
  expect(skeletonOf('export default function', 'null')).toBeNull();
  expect(skeletonOf('function', '<XSkeleton />')).toBeNull();
});

test('the redirect-only exceptions still only redirect', () => {
  for (const page of REDIRECT_ONLY_PAGES) {
    const source = readFileSync(resolve(appRoot, page), 'utf8');
    expect(source, page).toMatch(/redirect\(/);
    // No markup of their own: at most a component that redirects, under a Suspense without fallback.
    expect(source, page).not.toMatch(/<[a-z]/);
    expect(source, page).not.toMatch(/fallback=\{(?!null\})/);
  }
});

test('a loading file renders a skeleton instead of re-exporting another route', () => {
  const reExports = loadingFiles.filter((name) =>
    /from ['"]@\/app\//.test(readFileSync(resolve(appRoot, name), 'utf8')),
  );
  // The project-scoped job detail is the same page component as the
  // standalone job detail, so it shares that route's loading file.
  expect(reExports).toEqual(['(app)/auftraege/projekt/[projectNumber]/[jobNumber]/loading.tsx']);
});

// Busy signals (werkflow-design skill, "Loading states"): a placeholder is
// Skeleton, whose data-slot the browser settle step waits on
// (lib/testing/spec-support/busy-signals.ts). The app shell once pulsed through
// hand-built divs that no attribute named, so the visual settle had to wait on
// an animation class.
const SKELETON_SLOT = 'data-slot="skeleton"';
// A loading file may import a module that also serves the page, and the
// settings skeleton picks its section from the path.
const navigation = await import('next/navigation');
mock.module('next/navigation', () => ({ ...navigation, usePathname: () => '/einstellungen/profil' }));

/** Pulsing elements outside the Skeleton primitive; empty when every placeholder is Skeleton. */
function rawPulses(markup: string): string[] {
  return [...markup.matchAll(/<[a-z]+\b[^>]*\banimate-pulse\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !tag.includes(SKELETON_SLOT));
}

/** A skeleton: a function component that takes no props. */
function isPropLessComponent(value: unknown): value is () => ReactElement {
  return typeof value === 'function';
}

async function renderExport(specifier: string, name: string): Promise<string> {
  const loaded: unknown = await import(specifier);
  const component =
    typeof loaded === 'object' && loaded !== null
      ? Object.entries(loaded).find(([key]) => key === name)
      : null;
  if (!isPropLessComponent(component?.[1])) throw new Error(`${specifier} has no component ${name}`);
  return renderToStaticMarkup(createElement(component[1]));
}

test('every page skeleton renders registry skeletons only', async () => {
  const skeletons = [
    ...loadingFiles.map((name) => ({ name, specifier: resolve(appRoot, name), component: 'default' })),
    ...ownSkeletons.map(({ page, specifier, component }) => ({ name: page, specifier, component })),
  ];
  const findings: string[] = [];
  for (const { name, specifier, component } of skeletons) {
    const markup = await renderExport(specifier, component);
    if (!markup.includes(SKELETON_SLOT)) findings.push(`${name}: no Skeleton`);
    for (const pulse of rawPulses(markup)) findings.push(`${name}: ${pulse}`);
  }
  expect(findings).toEqual([]);
});

// The app shell fallback is read as source: a layout fixture replaces the
// module in the shared unit-test process (lib/testing/fixtures/app-layout-runtime.tsx).
test('the app shell placeholders render Skeleton', () => {
  for (const file of ['components/sidebar/app-shell-skeleton.tsx', 'components/sidebar/app-shell.tsx']) {
    const source = readFileSync(resolve(import.meta.dir, '../..', file), 'utf8');
    expect(source, file).toContain('<Skeleton ');
    expect(source, file).not.toMatch(/animate-pulse/);
  }
});

test('the placeholder check catches a raw pulse and passes the same shape through Skeleton', () => {
  const raw = renderToStaticMarkup(
    createElement('div', { className: 'h-4 w-24 rounded-sm bg-muted animate-pulse' }),
  );
  const registry = renderToStaticMarkup(createElement(Skeleton, { className: 'h-4 w-24 rounded-sm' }));
  expect(rawPulses(raw)).toHaveLength(1);
  expect(rawPulses(registry)).toEqual([]);
  expect(registry).toContain(SKELETON_SLOT);
});

test('the running-action primitives carry the busy signals', () => {
  const button = renderToStaticMarkup(
    createElement(Button, { pending: true }, createElement(Check), 'Speichern'),
  );
  expect(button).toContain('aria-busy="true"');
  expect(button).toContain('disabled=""');
  expect(button).toContain('data-slot="spinner"');
  const idle = renderToStaticMarkup(createElement(Button, { pending: false }, 'Speichern'));
  expect(idle).not.toContain('aria-busy');
  expect(idle).not.toContain('data-slot="spinner"');
  // A slotted button passes its one child through untouched (React.Children.only).
  const link = renderToStaticMarkup(
    createElement(Button, { asChild: true, pending: false }, createElement('a', { href: '/x' }, 'Öffnen')),
  );
  expect(link).toStartWith('<a');
  expect(renderToStaticMarkup(createElement(Spinner))).toContain('data-slot="spinner"');
  expect(renderToStaticMarkup(createElement(Spinner, { label: 'Wird geladen' }))).toContain('role="status"');
});
