'use client';

import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RecordPage } from '@/components/shared/record-page';
import { Skeleton } from '@/components/ui/skeleton';
import { useShownServerNavEntries } from '@/components/sidebar/server-nav-entry';
import { CALL_CUSTOMER, caseBack, CLOSE_CASE, CONVERT_CASE } from './case-frame';
import { CasePhotosSkeleton } from './case-photos';

/** A sent case while it loads. Without the release the page is not found, so nothing here names the feature. */
export function CasePageSkeleton() {
  const released = useShownServerNavEntries().some((entry) => entry.href === '/automationen');
  if (!released)
    return (
      <PageShell>
        <PageBody>
          <Skeleton className="h-64 w-full" />
        </PageBody>
      </PageShell>
    );
  return (
    <RecordPage
      variant="standard"
      back={caseBack}
      fallback="Kunde"
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        address: true,
        menu: true,
        quick: [CALL_CUSTOMER],
        next: { action: CONVERT_CASE, secondary: [CLOSE_CASE] },
        facts: [
          { id: 'kontakt', title: 'Kontakt', state: { kind: 'loading' } },
          { id: 'anfrage', title: 'Anfrage', state: { kind: 'loading' } },
        ],
        main: [
          { id: 'anliegen', title: 'Anliegen', state: { kind: 'loading' } },
          {
            id: 'fotos',
            title: 'Fotos',
            count: null,
            state: { kind: 'loading', skeleton: <CasePhotosSkeleton /> },
          },
        ],
      }}
    />
  );
}
