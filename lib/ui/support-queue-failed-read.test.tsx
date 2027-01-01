import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  PathnameContext,
  SearchParamsContext,
} from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { isValidElement, type ComponentProps, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { SupportQueue } from '@/components/support/support-queue';
import type { SupportQueueFrame } from '@/components/support/support-queue-columns';
import { BannerProvider } from '@/components/ui/banner';
import type { SupportQueueQuery } from '@/lib/problem-reports/schemas';
import { parseSupportQueueQuery } from '@/lib/problem-reports/support-queue-query';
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

const render = (content: ReactElement, address = '', replace: (href: string) => void = unused): string =>
  renderToStaticMarkup(
    <AppRouterContext.Provider value={{ ...router, replace }}>
      <PathnameContext.Provider value="/support">
        <SearchParamsContext.Provider value={new URLSearchParams(address)}>
          <BannerProvider>{content}</BannerProvider>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>,
  );

const queue = (page: SupportQueuePage | null, query = OPEN_REPORTS): string =>
  render(<SupportQueue page={page} query={query} />);

type Frame = ComponentProps<typeof SupportQueueFrame>;

/** Where a press in the queue without rows leads, from the address it is shown at. */
function pressed(address: string, total: number, press: (frame: Frame) => void): string[] {
  const query = parseSupportQueueQuery(Object.fromEntries(new URLSearchParams(address)));
  const opened: string[] = [];
  const frames: Frame[] = [];
  function Probe() {
    const element = SupportQueue({ page: { entries: [], total }, query });
    if (isValidElement<Frame>(element)) frames.push(element.props);
    return element;
  }
  render(<Probe />, address, (href) => opened.push(href));
  const [frame] = frames;
  if (!frame) throw new Error('The queue did not draw its frame.');
  press(frame);
  return opened;
}

const reset = ({ results }: Frame): void => {
  if ('kind' in results && results.kind === 'empty') results.empty.onReset?.();
};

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

test.each([
  {
    press: 'the way back from a missing page keeps both filters',
    total: 63,
    act: reset,
    opened: '/support?status=in_bearbeitung&einordnung=fehler',
  },
  { press: 'the filter reset clears both filters', total: 0, act: reset, opened: '/support?' },
  {
    press: 'another tab keeps the bucket and starts on the first page',
    total: 63,
    act: ({ status }: Frame): void => {
      if ('onChange' in status) status.onChange('erledigt');
    },
    opened: '/support?status=erledigt&einordnung=fehler',
  },
])('in the support queue $press', ({ total, act, opened }) => {
  expect(pressed('status=in_bearbeitung&einordnung=fehler&seite=9', total, act)).toEqual([opened]);
});
