import { Suspense } from 'react';
import { notFound } from 'next/navigation';

import { SupportReportPageSkeleton } from '@/components/loading-states/support-report-skeleton';
import { ProblemReportSignalsLive } from '@/components/problem-reports/problem-report-signals-live';
import { RecordPage } from '@/components/shared/record-page';
import { REPORT_PAGE, SUPPORT_AREA, SUPPORT_QUEUE_CRUMB } from '@/components/support/report-labels';
import { SupportReportDetail } from '@/components/support/support-report-detail';
import { TriageDraftProvider } from '@/components/support/support-triage-form';
import { readSupportProblemReport } from '@/lib/problem-reports/support-actions';
import { isSupportRefusal } from '@/lib/problem-reports/support-messages';

type ReportParams = Promise<{ reportId: string }>;

// One report, read per request through its action, which admits the caller
// as support itself. An id that names no report is the not-found page.
async function ReportData({ params }: { params: ReportParams }) {
  const { reportId } = await params;
  const result = await readSupportProblemReport(reportId);
  if (!result.success) {
    if (
      isSupportRefusal(result.error) ||
      result.error === 'report_not_found' ||
      result.error === 'invalid_input'
    )
      notFound();
    return (
      <RecordPage
        variant="standard"
        back={SUPPORT_QUEUE_CRUMB}
        eyebrow={SUPPORT_AREA}
        fallback={REPORT_PAGE.fallback}
        state={{ kind: 'failed', message: 'Die Meldung konnte nicht geladen werden' }}
      />
    );
  }
  return <SupportReportDetail key={result.report.id} report={result.report} />;
}

export default function SupportReportPage({ params }: { params: ReportParams }) {
  return (
    <>
      {/* Outside the report's read, so a later signal still reads a failed report again. */}
      <ProblemReportSignalsLive />
      {/* Above the report's read, so a failed read keeps what support typed for the retry. */}
      <TriageDraftProvider>
        <Suspense fallback={<SupportReportPageSkeleton />}>
          <ReportData params={params} />
        </Suspense>
      </TriageDraftProvider>
    </>
  );
}
