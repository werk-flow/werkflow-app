// check:changed scans app/**/{page,loading}.tsx
import { expect, mock, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Check } from 'lucide-react';
import { createElement, type ReactElement } from 'react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server';

import { RequestedOrganizationScope } from '@/components/organization/organization-context';
import { AttentionCountProvider } from '@/components/realtime/attention-count-provider';
import { Button } from '@/components/ui/button';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { casesWithoutReason } from '@/lib/conventions/register-reasons';
import { inertRouter } from '@/lib/testing/inert-router';

// Loading canon (werkflow-design skill): every route segment ships its own
// `loading.tsx` whose skeleton mirrors that page. Without one, a page inherits
// the nearest ancestor's skeleton and shows another page's layout while it
// loads (the four handover routes and ten settings subpages, 2026-10-01). The
// screens outside the app shell count too: sign-in shared one card skeleton
// for five forms and onboarding one block for four screens (UI audit of
// 2026-10-15). API routes render no page.

const appRoot = resolve(import.meta.dir, '../../app');

// Pages that only redirect never render, so they have nothing to mirror.
const REDIRECT_ONLY_PAGES: readonly string[] = ['(app)/service/page.tsx', 'page.tsx'];

const routeFiles = (fileName: string): string[] =>
  readdirSync(appRoot, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => !name.startsWith('api/'))
    .filter((name) => name === fileName || name.endsWith(`/${fileName}`));

const pages = routeFiles('page.tsx');

test('every page, inside the app shell and outside it, has a loading.tsx in its own folder', () => {
  const missing = pages.filter(
    (page) =>
      !REDIRECT_ONLY_PAGES.includes(page) && !existsSync(resolve(appRoot, dirname(page), 'loading.tsx')),
  );
  expect(missing).toEqual([]);
});

// A segment's loading.tsx wraps every route below it. While a child route's own segment is not there
// yet, the person sees the parent's skeleton first and the child's after it: the Übergabe opened on
// the job page's columns (werk-flow/werkflow-app#1054). Where routes lie below a page, a route group
// beside them narrows the boundary: `(page)` holds the page with its loading.tsx, or the child routes
// move into a group of their own, as `auftraege/(uebergabe)` does. The group is one more router
// level, 20 to 32 rendered components, so it goes to the side that is opened less. A page that
// returns its skeleton in its own Suspense instead is no way out: a click that lands while its
// prefetch still arrives keeps the old page on screen until the server answers.
/** Each loading.tsx folder whose boundary also covers another page. */
function coveringFolders(loading: readonly string[], allPages: readonly string[]): string[] {
  const pageFolders = allPages.map((page) => dirname(page));
  return loading
    .map((file) => dirname(file))
    .filter((folder) => pageFolders.some((other) => other.startsWith(`${folder}/`)))
    .sort();
}

/** Folder -> why its loading.tsx may cover the page below it (werk-flow/werkflow-planning#858). */
const COVERING_LOADING_FOLDERS: Readonly<Record<string, string>> = {
  upgrade:
    'Stripe returns to the page below /upgrade with a full load, so no navigation inside the app shows its skeleton first',
};

test('no loading.tsx covers another page', () => {
  expect(coveringFolders(routeFiles('loading.tsx'), pages)).toEqual(Object.keys(COVERING_LOADING_FOLDERS));
  expect(casesWithoutReason(COVERING_LOADING_FOLDERS)).toEqual([]);
});

test('the boundary check reports a parent route and passes a child in a group beside it', () => {
  const below = ['x/[id]/page.tsx', 'x/[id]/child/page.tsx', 'x/[idea]/page.tsx'];
  expect(coveringFolders(['x/[id]/loading.tsx', 'x/[id]/child/loading.tsx'], below)).toEqual(['x/[id]']);
  expect(coveringFolders(['x/[id]/child/loading.tsx', 'x/[idea]/loading.tsx'], below)).toEqual([]);
  expect(coveringFolders(['x/[id]/loading.tsx'], ['x/[id]/page.tsx', 'x/(c)/[id]/child/page.tsx'])).toEqual(
    [],
  );
  expect(coveringFolders(['x/(page)/loading.tsx'], ['x/(page)/page.tsx', 'x/[id]/page.tsx'])).toEqual([]);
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
  const reExports = routeFiles('loading.tsx').filter((name) =>
    /from ['"]@\/app\//.test(readFileSync(resolve(appRoot, name), 'utf8')),
  );
  // The project-scoped detail only shares the office view. Importing the role
  // switch would put the standalone employee layout on the project route.
  const nested = '(app)/auftraege/projekt/[projectNumber]/[jobNumber]/loading.tsx';
  expect(reExports).toEqual([nested]);
  expect(readFileSync(resolve(appRoot, nested), 'utf8').trim()).toBe(
    "export { JobDetailLoading as default } from '@/app/(app)/auftraege/[jobNumber]/loading';",
  );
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

/** A loading file's default export: a function component that takes no props. */
function isPropLessComponent(value: unknown): value is () => ReactElement {
  return typeof value === 'function';
}

/** Blocks inside a paragraph: the parser closes the paragraph before them, so the page hydrates another tree. */
function blocksInParagraphs(markup: string): string[] {
  return [...markup.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].flatMap(
    ([, content = '']) => content.match(/<(?:div|p|ul|ol|dl|section|h[1-6]|table|form)\b[^>]*>/g) ?? [],
  );
}

async function renderDefault(path: string): Promise<string> {
  const loaded: unknown = await import(path);
  const component =
    typeof loaded === 'object' && loaded !== null && 'default' in loaded ? loaded.default : undefined;
  if (!isPropLessComponent(component)) throw new Error(`${path} has no default component`);
  // A loading file renders inside the app's providers, which tell it the organization, the account and the open counts.
  // The time page's picks its view from the search: a context, because a module double would reach later test files.
  const inProviders = (): ReactElement =>
    RequestedOrganizationScope({
      organizationId: '00000000-0000-4000-8000-000000000001',
      children: UserProfileProvider({
        children: createElement(AttentionCountProvider, null, createElement(component)),
      }),
    });
  // An office skeleton can be a download of its own, so the check waits for the finished markup.
  const markup = await renderToReadableStream(
    createElement(
      AppRouterContext.Provider,
      { value: inertRouter },
      createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams() },
        createElement(inProviders),
      ),
    ),
  );
  await markup.allReady;
  return new Response(markup).text();
}

test('every loading file renders registry skeletons only, and no block in a paragraph', async () => {
  const findings: string[] = [];
  for (const name of routeFiles('loading.tsx')) {
    const markup = await renderDefault(resolve(appRoot, name));
    if (!markup.includes(SKELETON_SLOT)) findings.push(`${name}: no Skeleton`);
    for (const pulse of rawPulses(markup)) findings.push(`${name}: ${pulse}`);
    for (const block of blocksInParagraphs(markup)) findings.push(`${name}: in a paragraph, ${block}`);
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

test('the paragraph check catches a Skeleton in a paragraph and passes a span', () => {
  const paragraph = (child: ReactElement) => renderToStaticMarkup(createElement('p', null, child));
  expect(blocksInParagraphs(paragraph(createElement(Skeleton)))).toHaveLength(1);
  expect(blocksInParagraphs(paragraph(createElement('span', skeletonProps())))).toEqual([]);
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
