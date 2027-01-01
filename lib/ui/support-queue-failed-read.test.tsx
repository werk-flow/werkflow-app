import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  PathnameContext,
  SearchParamsContext,
} from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

import { SupportQueue } from '@/components/support/support-queue';
import { BannerProvider } from '@/components/ui/banner';
import type { SupportQueuePage } from '@/lib/problem-reports/types';

// Rule test: a queue whose read failed says so. Shown as an empty list it
// would tell support that every report is done.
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

const openReports = (page: SupportQueuePage | null): string =>
  renderToStaticMarkup(
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value="/support">
        <SearchParamsContext.Provider value={new URLSearchParams()}>
          <BannerProvider>
            <SupportQueue page={page} query={{ status: 'offen', bucket: 'alle', page: 1 }} />
          </BannerProvider>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>,
  );

test('a failed read of the support queue never looks like a queue without open reports', () => {
  const failed = openReports(null);
  expect(failed).toContain(NOT_LOADED);
  expect(failed).not.toContain(ALL_DONE);
  const empty = openReports({ entries: [], total: 0 });
  expect(empty).toContain(ALL_DONE);
  expect(empty).not.toContain(NOT_LOADED);
});
