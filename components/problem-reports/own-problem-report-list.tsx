import type { ReactNode } from 'react';
import { ListPageContent, ListPageRows } from '@/components/shared/list-page';
import { ListRow } from '@/components/ui/list-row';
import { TableCell, TableRow } from '@/components/ui/table';
import type { OwnProblemReport } from '@/lib/problem-reports/types';
import { formatBerlinDateTime } from '@/lib/utils';
import { AutomaticAnswerBadge } from './automatic-answer-badge';
import { ReportTable } from './own-problem-report-columns';
import { ReportStatusBadge } from './report-status-badge';

function Description({ report }: { report: OwnProblemReport }) {
  return (
    <span className="line-clamp-3 wrap-anywhere">
      {report.description ?? 'Die Beschreibung ist nach ihrer Frist gelöscht.'}
    </span>
  );
}

function Answer({ report }: { report: OwnProblemReport }) {
  const response = report.response ?? 'Noch keine Antwort';
  return (
    <div className="text-muted-foreground wrap-anywhere">
      <span className="font-medium text-foreground md:hidden">Antwort: </span>
      {report.responseByAgent && (
        <>
          <AutomaticAnswerBadge className="align-middle" />{' '}
        </>
      )}
      <span>{response}</span>
    </div>
  );
}

function ReportRow({ report }: { report: OwnProblemReport }) {
  return (
    <ListRow variant="result" className="grid grid-cols-1 gap-0.5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold tabular-nums">Nr. {report.number}</span>
        <ReportStatusBadge status={report.status} />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">
        {formatBerlinDateTime(report.createdAt)}
      </span>
      <Description report={report} />
      <Answer report={report} />
    </ListRow>
  );
}

// Keep the report beside the first line even when an answer spans several screens.
// The padding of a phone row centers a single line in the smallest row height.
// No cell claims a width, so the header alone sizes the columns.
function ReportCell({ children }: { children: ReactNode }) {
  return (
    <TableCell
      className="max-w-0"
      style={{ verticalAlign: 'top', paddingBlock: 'calc(var(--spacing) * 3.5)' }}
    >
      {children}
    </TableCell>
  );
}

function ReportRows({ reports }: { reports: readonly OwnProblemReport[] }) {
  return (
    <>
      <ListPageRows composed>
        {reports.map((report) => (
          <ReportRow key={report.id} report={report} />
        ))}
      </ListPageRows>
      <ReportTable>
        {reports.map((report) => (
          <TableRow key={report.id}>
            <ReportCell>
              <span className="font-semibold tabular-nums">{report.number}</span>
            </ReportCell>
            <ReportCell>
              <span className="whitespace-nowrap tabular-nums">{formatBerlinDateTime(report.createdAt)}</span>
            </ReportCell>
            <ReportCell>
              <ReportStatusBadge status={report.status} />
            </ReportCell>
            <ReportCell>
              <Description report={report} />
            </ReportCell>
            <ReportCell>
              <Answer report={report} />
            </ReportCell>
          </TableRow>
        ))}
      </ReportTable>
    </>
  );
}

export function OwnProblemReportList({ reports }: { reports: readonly OwnProblemReport[] }) {
  if (reports.length === 0) {
    return (
      <ListPageContent
        results={{
          kind: 'empty',
          empty: {
            title: 'Noch keine Meldungen',
            reason: 'Du hast noch kein Problem gemeldet.',
            nextStep:
              'Wenn etwas nicht funktioniert, tippe auf „Problem melden“. Hier siehst du dann den Stand und die Antwort vom Support.',
          },
        }}
      />
    );
  }
  return <ListPageContent results={{ kind: 'ready', content: <ReportRows reports={reports} /> }} />;
}
