'use client';

import { CALL_CUSTOMER, ROUTE_TO_CUSTOMER } from '@/components/shared/contact-actions';
import { UnreleasedPageSkeleton } from '@/components/shared/list-page-frame';
import { RecordPage } from '@/components/shared/record-page';
import { Skeleton } from '@/components/ui/skeleton';
import { useShownServerNavEntries } from '@/components/sidebar/server-nav-entry';
import { PHOTO_CHECK_NOTE } from '@/lib/photo-cases/messages';
import { ASK_CUSTOMER, caseBack, CASE_PDF, CASE_PHOTOS_GRID, CLOSE_CASE, CONVERT_CASE } from './case-frame';

/** The topic, the customer's own words and the answers under their questions, as most cases are sent. */
function ConcernSkeleton() {
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-24" />
        </div>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-3/4" />
        </div>
      </div>
      {[1, 2, 3].map((answer) => (
        <div key={answer} className="grid gap-0.5">
          <div className="flex h-4 items-center">
            <Skeleton className="h-3 w-40" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Two photos, which fill a row on a phone, and the motifs without one. */
function CasePhotosSkeleton() {
  return (
    <>
      <div className={CASE_PHOTOS_GRID}>
        {[1, 2].map((photo) => (
          <div key={photo}>
            <Skeleton className="aspect-square w-full rounded-lg" />
            <div className="mt-2 flex h-5 items-center">
              <Skeleton className="h-3.5 w-2/3" />
            </div>
            <div className="mt-0.5 flex h-5 items-center">
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex h-5 items-center">
        <Skeleton className="h-3 w-1/2" />
      </div>
    </>
  );
}

/** A sent case while it loads. Without the release the page is not found, so nothing here names the feature. */
export function CasePageSkeleton() {
  const released = useShownServerNavEntries().some((entry) => entry.href === '/automationen');
  if (!released) return <UnreleasedPageSkeleton />;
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
