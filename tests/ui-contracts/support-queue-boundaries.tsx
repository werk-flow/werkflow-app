import type { ReactElement } from 'react';

import { SupportQueue } from '@/components/support/support-queue';
import { BannerProvider } from '@/components/ui/banner';
import { parseSupportQueueQuery } from '@/lib/problem-reports/support-queue-query';
import type { SupportQueueEntry } from '@/lib/problem-reports/types';
import { useSearchParams } from './list-navigation-service-boundaries';

// Support's queue on its real navigation hook: the spec reads each address the queue asks for.

const report: SupportQueueEntry = {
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
};
/** Each organization counts its own reports, so two of them have a Nr. 3. */
const ENTRIES = [
  report,
  { ...report, id: '33500000-0000-4000-8000-000000000102', organizationName: 'Bad & Wärme Lindner KG' },
];

export function SupportQueueContractFixture(): ReactElement {
  const query = parseSupportQueueQuery(Object.fromEntries(useSearchParams()));
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <SupportQueue query={query} page={{ entries: ENTRIES, total: ENTRIES.length }} />
      </main>
    </BannerProvider>
  );
}
