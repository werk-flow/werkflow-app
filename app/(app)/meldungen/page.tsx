import { Suspense } from 'react';

import { MELDUNGEN_HEADER } from '@/components/loading-states/meldungen-page-skeleton';
import { OwnProblemReportListSkeleton } from '@/components/problem-reports/own-problem-report-columns';
import { OwnProblemReportList } from '@/components/problem-reports/own-problem-report-list';
import { ProblemReportSignalsLive } from '@/components/problem-reports/problem-report-signals-live';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { listOwnProblemReports } from '@/lib/problem-reports/actions';

async function OwnProblemReports() {
  const result = await listOwnProblemReports();
  if (!result.success) {
    return (
      <ListPageContent
        results={{ kind: 'failed', message: 'Deine Meldungen konnten nicht geladen werden' }}
      />
    );
  }
  return <OwnProblemReportList reports={result.reports} />;
}

export default function MeldungenPage() {
  return (
    <ListPage title={MELDUNGEN_HEADER.title} summary={MELDUNGEN_HEADER.summary}>
      {/* A support update must refresh even a failed read. */}
      <ProblemReportSignalsLive />
      <Suspense fallback={<OwnProblemReportListSkeleton />}>
        <OwnProblemReports />
      </Suspense>
    </ListPage>
  );
}
