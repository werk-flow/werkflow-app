// Rule test: the Anlagen list's empty state names the real reason and its way
// back. „Alle Anlagen sind archiviert.“ with „Archivierte anzeigen“ shows only
// when nothing active exists at all, never for a page past the end; the search
// reset keeps the archive view a person chose (werk-flow/werkflow-planning#917,
// review findings S8 and S11). The list renders once on the server renderer
// with its navigation, live read and organization replaced, and the test calls
// the reset it received. The file spawns itself: module mocks stay in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import type { EquipmentListQuery, EquipmentPage } from '@/lib/installed-equipment/list-page';

const FIXTURE_FLAG = 'EQUIPMENT_EMPTY_STATE_FIXTURE';

type ShownEmptyState = { title: string; reason: string; onReset?: () => void; resetLabel?: string };

async function runFixture(): Promise<void> {
  const shown: ShownEmptyState[] = [];
  const navigations: Record<string, unknown>[] = [];

  // The create dialog's server actions load server modules; nothing here calls them.
  mock.module('server-only', () => ({}));

  mock.module('@/components/ui/empty-state', () => ({
    EmptyState: (props: ShownEmptyState) => {
      shown.push(props);
      return null;
    },
  }));
  mock.module('@/hooks/use-list-navigation', () => ({
    useListNavigation: () => ({
      busy: false,
      navigate: (params: Record<string, unknown>) => {
        navigations.push(params);
      },
    }),
  }));
  const liveView = await import('@/hooks/use-live-view');
  mock.module('@/hooks/use-live-view', () => ({
    ...liveView,
    useLiveView: ({ initialData }: { initialData: EquipmentPage }) => ({
      data: initialData,
      isStale: false,
      refresh: async () => {},
      invalidate: () => {},
      replace: () => {},
    }),
  }));
  mock.module('@/lib/data/background-read-client', () => ({
    readInBackground: () => Promise.reject(new Error('no read here')),
  }));
  const organization = await import('@/components/organization/organization-context');
  mock.module('@/components/organization/organization-context', () => ({
    ...organization,
    useOrganization: () => ({ activeOrgId: 'org-1' }),
  }));

  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { BannerProvider } = await import('@/components/ui/banner');
  const { EquipmentListContent } = await import('@/components/service/equipment-list-content');

  /** The empty state the list shows for this page and query, and the navigations its reset asks for. */
  function emptyStateFor(page: Partial<EquipmentPage>, query: Partial<EquipmentListQuery>) {
    shown.length = 0;
    navigations.length = 0;
    renderToStaticMarkup(
      createElement(BannerProvider, {
        children: createElement(EquipmentListContent, {
          initialPage: { equipment: [], total: 0, hasAnyEquipment: true, ...page },
          query: { search: '', category: 'all', includeArchived: false, page: 1, ...query },
        }) satisfies ReactNode,
      }),
    );
    assert.equal(shown.length, 1, 'the list shows exactly one empty state');
    const [state] = shown;
    assert.ok(state);
    return state;
  }

  const onlyArchived = emptyStateFor({ total: 0 }, {});
  assert.equal(onlyArchived.reason, 'Alle Anlagen sind archiviert.');
  assert.equal(onlyArchived.resetLabel, 'Archivierte anzeigen');
  onlyArchived.onReset?.();
  assert.equal(navigations.length, 1);
  assert.equal(navigations[0]?.archived, '1', 'its reset shows the archived equipment');
  assert.equal(navigations[0]?.page, 1);

  const pastTheEnd = emptyStateFor({ total: 50 }, { page: 2 });
  assert.notEqual(
    pastTheEnd.reason,
    'Alle Anlagen sind archiviert.',
    'a page past the end is no archive case',
  );
  assert.equal(pastTheEnd.resetLabel, undefined);
  pastTheEnd.onReset?.();
  assert.equal(navigations[0]?.page, 1, 'its reset returns to the first page');

  for (const filtered of [{ search: 'Vaillant' }, { category: 'heat_generation' as const }]) {
    const narrowed = emptyStateFor({ total: 0 }, filtered);
    assert.notEqual(
      narrowed.reason,
      'Alle Anlagen sind archiviert.',
      'a search or category is no archive case',
    );
  }

  const searchedInArchive = emptyStateFor({ total: 0 }, { search: 'Vaillant', includeArchived: true });
  assert.equal(searchedInArchive.reason, 'Zu Suche und Filtern passt keine Anlage.');
  searchedInArchive.onReset?.();
  assert.equal(navigations.length, 1);
  const [reset] = navigations;
  assert.equal(reset?.q, '', 'the reset clears the search');
  assert.equal(reset?.category, null, 'the reset clears the category');
  assert.ok(reset && !('archived' in reset), 'the reset keeps the archive view');

  const searchedActive = emptyStateFor({ total: 0 }, { search: 'Vaillant' });
  assert.equal(
    searchedActive.reason,
    'Zu Suche und Filtern passt keine Anlage. Archivierte Anlagen sind ausgeblendet.',
    'while the archive is hidden the reason says so',
  );

  const noEquipment = emptyStateFor({ total: 0, hasAnyEquipment: false }, {});
  assert.equal(noEquipment.onReset, undefined, 'an organization without equipment gets no reset');
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('the Anlagen empty state offers archived equipment only when nothing active exists, and its reset keeps the archive view', async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      cwd: `${import.meta.dir}/../..`,
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
