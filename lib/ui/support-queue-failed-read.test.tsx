import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  PathnameContext,
  SearchParamsContext,
} from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

import { SupportQueue } from '@/components/support/support-queue';
import { BannerProvider } from '@/components/ui/banner';
import type { SupportQueueQuery } from '@/lib/problem-reports/schemas';
import type { SupportQueuePage } from '@/lib/problem-reports/types';

// Rule test: a queue whose read failed or whose page is gone says so. Shown as
// an empty list it would tell support that no report is left.
const NOT_LOADED = 'Die Meldungen konnten nicht geladen werden';
const ALL_DONE = 'Keine offenen Meldungen';

const unused = (): void => {
  throw new Error('The queue navigates only after a press.');
};
const router = {
  bfcacheId: '',
  back: unused,
  forward: unused,
  refresh: unused,
  push: unused,
  replace: unused,
  prefetch: unused,
};

const OPEN_REPORTS: SupportQueueQuery = { status: 'offen', bucket: 'alle', page: 1 };

const queue = (page: SupportQueuePage | null, query = OPEN_REPORTS): string =>
  renderToStaticMarkup(
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value="/support">
        <SearchParamsContext.Provider value={new URLSearchParams()}>
          <BannerProvider>
            <SupportQueue page={page} query={query} />
          </BannerProvider>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>,
  );

test('a failed read of the support queue never looks like a queue without open reports', () => {
  const failed = queue(null);
  expect(failed).toContain(NOT_LOADED);
  expect(failed).not.toContain(ALL_DONE);
  const empty = queue({ entries: [], total: 0 });
  expect(empty).toContain(ALL_DONE);
  expect(empty).not.toContain(NOT_LOADED);
});

test('a page past the end of the support queue leads to the first page instead of saying that nothing matches', () => {
  const expired = queue({ entries: [], total: 63 }, { status: 'in_bearbeitung', bucket: 'fehler', page: 9 });
  expect(expired).toContain('Seite nicht mehr vorhanden');
  expect(expired).toContain('Zur ersten Seite</button>');
  expect(expired).not.toContain('Keine Meldungen gefunden');
});
