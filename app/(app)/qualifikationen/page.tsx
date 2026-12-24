import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { OwnQualificationOverview } from '@/components/mitarbeiter/own-qualification-overview';
import {
  QualifikationenContentSkeleton,
  QualifikationenFrame,
} from '@/components/loading-states/qualifikationen-page-skeleton';
import { ListPageContent } from '@/components/shared/list-page';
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
      <ListPageContent
        results={{ kind: 'failed', message: 'Deine Qualifikationen konnten nicht geladen werden' }}
      />
    );
  }
  return <OwnQualificationOverview profile={result.data} />;
}

export default function QualificationsPage() {
  return (
    <QualifikationenFrame>
      <Suspense fallback={<QualifikationenContentSkeleton />}>
        <QualificationsData />
      </Suspense>
    </QualifikationenFrame>
  );
}
