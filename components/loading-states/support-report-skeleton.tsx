import { FormBody } from '@/components/shared/form-body';
import { RecordPage } from '@/components/shared/record-page';
import { RecordRow } from '@/components/shared/record-rows';
import { ReportContextSkeleton } from '@/components/support/report-context';
import { REPORT_PAGE, SUPPORT_AREA, SUPPORT_QUEUE_CRUMB } from '@/components/support/report-labels';
import { ReportTextSkeleton, TriageFieldsSkeleton } from '@/components/support/report-placeholders';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

/** Mirrors a report's page while its number is not known yet. */
export function SupportReportPageSkeleton() {
  return (
    <RecordPage
      variant="standard"
      back={SUPPORT_QUEUE_CRUMB}
      eyebrow={SUPPORT_AREA}
      fallback={REPORT_PAGE.fallback}
      refresh={REPORT_PAGE.refresh}
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        next: {
          detail: true,
          content: (
            <>
              <ReportTextSkeleton />
              <FormBody
                state={{
                  kind: 'loading',
                  sections: [{ title: REPORT_PAGE.triage.title, fields: <TriageFieldsSkeleton /> }],
                  submit: { label: REPORT_PAGE.triage.submit },
                }}
              />
            </>
          ),
        },
        main: [
          { id: 'screenshot', state: { kind: 'loading' } },
          {
            id: 'original',
            title: REPORT_PAGE.original,
            stacked: true,
            state: {
              kind: 'loading',
              skeleton: (
                <>
                  <ReportTextSkeleton />
                  <ButtonSkeleton variant="outline">{REPORT_PAGE.openOriginal}</ButtonSkeleton>
                </>
              ),
            },
          },
        ],
        facts: [
          {
            id: 'angaben',
            title: REPORT_PAGE.facts,
            state: { kind: 'loading', skeleton: <ReportContextSkeleton /> },
          },
        ],
        history: [
          {
            id: 'verlauf',
            title: REPORT_PAGE.history,
            state: {
              kind: 'loading',
              skeleton: (
                <div className="divide-y">
                  {Array.from({ length: 4 }, (_, index) => (
                    <RecordRow key={index} kind="history" loading date="">
                      {null}
                    </RecordRow>
                  ))}
                </div>
              ),
            },
          },
        ],
      }}
    />
  );
}
