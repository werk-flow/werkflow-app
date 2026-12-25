import { useEffect, useState, type ReactElement } from 'react';

import { SupportQueuePageSkeleton } from '@/components/loading-states/support-queue-page-skeleton';
import { ListPage } from '@/components/shared/list-page';
import { ListRange } from '@/components/shared/list-pagination';
import {
  SUPPORT_AREA,
  SUPPORT_QUEUE_SUBTITLE,
  SUPPORT_QUEUE_TITLE,
} from '@/components/support/report-labels';
import { SupportQueue } from '@/components/support/support-queue';
import { SUPPORT_QUEUE_PRIMARY } from '@/components/support/support-queue-columns';
import { BannerProvider } from '@/components/ui/banner';
import { parseSupportQueueQuery } from '@/lib/problem-reports/support-queue-query';
import type { SupportQueueEntry } from '@/lib/problem-reports/types';
import { useSearchParams } from './list-navigation-service-boundaries';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

// Support's queue for its contract: the real list on its real navigation hook, with the address as the
// route's state. The spec commits each address and says whether its read answers, still runs or failed.

declare global {
  interface Window {
    uiContractSupportQueue: {
      state: 'ready' | 'loading' | 'failed';
      entries: SupportQueueEntry[];
      /** More reports than the shown page holds. */
      total: number | null;
    };
  }
}

const report = {
  id: '33500000-0000-4000-8000-000000000101',
  number: 3,
  organizationName: 'Haustechnik Sonnenberg GmbH',
  createdAt: '2026-11-02T08:15:00.000Z',
  status: 'in_bearbeitung',
  bucket: 'fehler',
  assigneeName: 'Sina Sommer',
  scrubState: 'bereinigt',
  scrubbedDescription: 'Die Zwischensumme im Angebot stimmt nicht mit den Positionen überein.',
  originalsDeleted: false,
  filedForCaller: false,
} as const satisfies SupportQueueEntry;

window.uiContractSupportQueue = {
  state: 'ready',
  total: null,
  entries: [
    report,
    {
      ...report,
      id: '33500000-0000-4000-8000-000000000102',
      number: 118,
      organizationName: 'Energie- und Gebäudetechnik Wilhelmshöhe-Süd GmbH & Co. KG',
      createdAt: '2026-11-03T13:40:00.000Z',
      filedForCaller: true,
      scrubbedDescription:
        'Beim Aufmaß springt die Einheit nach dem Speichern auf Stück zurück. [Name] hat es auf zwei Geräten versucht, danach fehlten auch die Fotos der Baustelle und der Auftrag ließ sich nicht mehr abschließen.',
    },
    {
      ...report,
      id: '33500000-0000-4000-8000-000000000103',
      number: 4,
      createdAt: '2026-11-04T06:05:00.000Z',
      status: 'eingegangen',
      bucket: null,
      assigneeName: null,
      scrubState: 'ausstehend',
      scrubbedDescription: null,
    },
  ],
};

export function SupportQueueContractFixture(): ReactElement {
  const searchParams = useSearchParams();
  const [, readAgain] = useState(0);
  useEffect(() => {
    const read = (): void => readAgain((count) => count + 1);
    window.addEventListener(ROUTE_REFRESH_EVENT, read);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, read);
  }, []);
  const query = parseSupportQueueQuery(Object.fromEntries(searchParams));
  const { state, entries, total } = window.uiContractSupportQueue;
  const shown = entries.filter(
    ({ status, bucket }) =>
      (query.status === 'alle' ||
        (query.status === 'offen'
          ? status === 'eingegangen' || status === 'in_bearbeitung'
          : status === query.status)) &&
      (query.bucket === 'alle' || bucket === (query.bucket === 'ohne' ? null : query.bucket)),
  );
  return (
    <BannerProvider>
      <main className="h-dvh overflow-hidden bg-background">
        {state === 'loading' ? (
          <SupportQueuePageSkeleton />
        ) : (
          <ListPage
            eyebrow={SUPPORT_AREA}
            title={SUPPORT_QUEUE_TITLE}
            summary={
              <>
                {SUPPORT_QUEUE_SUBTITLE}{' '}
                {state === 'ready' && total === null && shown.length > 0 && (
                  <ListRange total={shown.length} />
                )}
              </>
            }
            primary={{ ...SUPPORT_QUEUE_PRIMARY, kind: 'link', href: '/support/aufnehmen' }}
          >
            <SupportQueue
              query={query}
              page={state === 'failed' ? null : { entries: shown, total: total ?? shown.length }}
            />
          </ListPage>
        )}
      </main>
    </BannerProvider>
  );
}
