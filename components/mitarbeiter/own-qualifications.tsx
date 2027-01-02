import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { OwnQualificationOverview } from '@/components/mitarbeiter/own-qualification-overview';
import { OwnQualificationSectionsSkeleton } from '@/components/mitarbeiter/own-qualification-sections';
import { KeptRecord } from '@/components/shared/kept-record';
import { RegionContent } from '@/components/shared/section';
import { getCachedUser } from '@/lib/data/cached';
import { getOwnQualificationProfile } from '@/lib/qualifications/actions';

// The read streams behind Suspense, so the page around it renders at once.
async function OwnQualificationsData() {
  const {
    data: { user },
  } = await getCachedUser();
  if (!user) redirect('/login');

  const result = await getOwnQualificationProfile();
  return (
    <KeptRecord recordId={user.id} failed={!result.success}>
      {result.success ? (
        <OwnQualificationOverview profile={result.data} />
      ) : (
        <RegionContent
          state={{ kind: 'failed', message: 'Deine Qualifikationen konnten nicht geladen werden' }}
        />
      )}
    </KeptRecord>
  );
}

/** The signed-in person's own teams and qualifications, in their profile and on `/qualifikationen`. */
export function OwnQualifications() {
  return (
    <Suspense fallback={<OwnQualificationSectionsSkeleton />}>
      <OwnQualificationsData />
    </Suspense>
  );
}
