import { ReportStatusBadge } from '@/components/problem-reports/report-status-badge';
import { RecordPage } from '@/components/shared/record-page';
import { RecordRow } from '@/components/shared/record-rows';
import { EmptyState } from '@/components/ui/empty-state';
import { PROBLEM_REPORT_STATUS_LABELS } from '@/lib/problem-reports/messages';
import { PROBLEM_REPORT_BUCKET_LABELS } from '@/lib/problem-reports/support-messages';
import type { SupportReport, SupportReportHistoryEntry } from '@/lib/problem-reports/types';
import { formatBerlinDateTime } from '@/lib/utils';
import { SupportOriginalSection } from './support-original-section';
import { ReportContext } from './report-context';
import {
  BucketBadge,
  NOT_SORTED,
  REPORT_PAGE,
  ScrubbedText,
  SUPPORT_AREA,
  SUPPORT_QUEUE_CRUMB,
} from './report-labels';
import { SupportTriageForm } from './support-triage-form';

// One report's record page as support works on it: the scrubbed copy above
// the triage form, the redrawn screenshot, the original behind its own
// button, the device's facts, and the history of every change and opening.

function historySentence(change: SupportReportHistoryEntry['change']): string {
  switch (change.kind) {
    case 'status':
      return change.to
        ? `Status auf „${PROBLEM_REPORT_STATUS_LABELS[change.to]}“ gesetzt`
        : 'Status geändert';
    case 'bucket':
      return change.to
        ? `Als „${PROBLEM_REPORT_BUCKET_LABELS[change.to]}“ eingeordnet`
        : 'Einordnung entfernt';
    case 'assignee':
      return change.toName ? `Zuständig: ${change.toName}` : 'Zuständigkeit entfernt';
    case 'response':
      return 'Antwort an die Person geändert';
    case 'original_opened':
      return change.attachment ? 'Anhang heruntergeladen' : 'Original geöffnet';
    case 'handed_out':
      return change.part === 'copy' ? 'Bereinigte Kopie abgerufen' : 'Screenshot abgerufen';
  }
}

function ReportHistory({ history }: { history: readonly SupportReportHistoryEntry[] }) {
  if (history.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Einträge."
        reason="Seit dem Eingang hat niemand die Meldung geändert oder ihr Original geöffnet."
        nextStep="Jede Änderung und jedes Öffnen steht hier."
      />
    );
  return (
    <ol className="divide-y">
      {history.map((entry) => (
        <li key={entry.id}>
          <RecordRow kind="history" date={formatBerlinDateTime(entry.createdAt)}>
            <span>{historySentence(entry.change)}</span> · {entry.actorName}
          </RecordRow>
        </li>
      ))}
    </ol>
  );
}

export function SupportReportDetail({ report }: { report: SupportReport }) {
  const number = `Nr. ${report.number}`;
  const hasCopy = report.scrubbedDescription !== null;
  return (
    <RecordPage
      variant="standard"
      back={SUPPORT_QUEUE_CRUMB}
      eyebrow={SUPPORT_AREA}
      number={number}
      refresh={REPORT_PAGE.refresh}
      state={{
        kind: 'ready',
        title: `Meldung ${number}`,
        badges: (
          <>
            <ReportStatusBadge status={report.status} />
            {report.bucket === null ? <span>{NOT_SORTED}</span> : <BucketBadge bucket={report.bucket} />}
          </>
        ),
        customer: report.organizationName,
        next: {
          title: 'Meldung',
          detail: (
            <span className="text-xs">
              Gesendet am {formatBerlinDateTime(report.createdAt)}
              {report.filedForCaller ? ' · telefonisch aufgenommen' : ''}
            </span>
          ),
          content: (
            <>
              <p>
                <ScrubbedText entry={report} />
              </p>
              <SupportTriageForm report={report} />
            </>
          ),
        },
        main: [
          report.screenshotUrl
            ? {
                id: 'screenshot',
                image: {
                  src: report.screenshotUrl,
                  alt: 'Neu gezeichneter Screenshot der Meldung, mit Platzhaltern statt Kundendaten',
                },
              }
            : {
                id: 'screenshot',
                state: {
                  kind: 'ready',
                  content: <p className="text-action text-muted-foreground">Ohne Screenshot gesendet.</p>,
                },
              },
          {
            id: 'original',
            title: REPORT_PAGE.original,
            stacked: true,
            state: { kind: 'ready', content: <SupportOriginalSection report={report} /> },
          },
        ],
        // A context without its scrubbed description stays out, as the description does.
        ...(hasCopy && {
          facts: [
            {
              id: 'angaben',
              title: REPORT_PAGE.facts,
              state: { kind: 'ready', content: <ReportContext context={report.scrubbedContext} /> },
            },
          ],
        }),
        history: [
          {
            id: 'verlauf',
            title: REPORT_PAGE.history,
            state: { kind: 'ready', content: <ReportHistory history={report.history} /> },
          },
        ],
      }}
    />
  );
}
