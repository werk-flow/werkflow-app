'use client';

import { CALL_CUSTOMER, ROUTE_TO_CUSTOMER } from '@/components/shared/contact-actions';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RecordPage } from '@/components/shared/record-page';
import { Skeleton } from '@/components/ui/skeleton';
import { useShownServerNavEntries } from '@/components/sidebar/server-nav-entry';
import { PHOTO_CHECK_NOTE } from '@/lib/photo-cases/case-page';
import { ASK_CUSTOMER, caseBack, CASE_PDF, CLOSE_CASE, CONVERT_CASE } from './case-frame';
import { CasePhotosSkeleton } from './case-photos';

/** The topic, the customer's own words and, after an empty line, an answer: how most cases are sent. */
function ConcernSkeleton() {
  return (
    <div className="grid gap-1">
      <div className="flex h-5 items-center">
        <Skeleton className="h-3.5 w-24" />
      </div>
      <div className="grid gap-5">
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-3/4" />
        </div>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-1/2" />
        </div>
      </div>
    </div>
  );
}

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
        shortTitle: true,
        badges: 'small',
        customer: true,
        address: true,
        action: CASE_PDF,
        menu: true,
        quick: [CALL_CUSTOMER, ROUTE_TO_CUSTOMER],
        next: { action: CONVERT_CASE, secondary: [ASK_CUSTOMER, CLOSE_CASE] },
        facts: [
          { id: 'kontakt', title: 'Kontakt', state: { kind: 'loading' } },
          { id: 'anfrage', title: 'Anfrage', state: { kind: 'loading' } },
        ],
        main: [
          { id: 'anliegen', title: 'Anliegen', state: { kind: 'loading', skeleton: <ConcernSkeleton /> } },
          {
            id: 'fotos',
            title: 'Fotos',
            count: null,
            note: PHOTO_CHECK_NOTE,
            state: { kind: 'loading', skeleton: <CasePhotosSkeleton /> },
          },
        ],
      }}
    />
  );
}
