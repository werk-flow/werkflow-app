import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { OwnQualificationOverview } from '@/components/mitarbeiter/own-qualification-overview';
import {
  QUALIFIKATIONEN_HEADER,
  QualifikationenContentSkeleton,
} from '@/components/loading-states/qualifikationen-page-skeleton';
import { ListPage } from '@/components/shared/list-page';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { getCachedUser } from '@/lib/data/cached';
import { getOwnQualificationProfile } from '@/lib/qualifications/actions';

// The profile fetch streams behind Suspense so the page frame renders
// immediately instead of blocking on the full qualification profile.
async function QualificationsData() {
  const {
    data: { user },
  } = await getCachedUser();
  if (!user) redirect('/login');

  const result = await getOwnQualificationProfile();

  if (!result.success) {
    return (
      <ListContentFrame
        results={{ kind: 'failed', message: 'Deine Qualifikationen konnten nicht geladen werden' }}
      />
    );
  }
  return <OwnQualificationOverview profile={result.data} />;
}

export default function QualificationsPage() {
  return (
    <ListPage title={QUALIFIKATIONEN_HEADER.title} summary={QUALIFIKATIONEN_HEADER.summary}>
      <Suspense fallback={<QualifikationenContentSkeleton />}>
        <QualificationsData />
      </Suspense>
    </ListPage>
  );
}
