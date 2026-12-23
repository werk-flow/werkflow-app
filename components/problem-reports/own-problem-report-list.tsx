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
    <ListRow variant="result" className="grid gap-0.5">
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
            <TableCell className="font-semibold tabular-nums">{report.number}</TableCell>
            <TableCell className="tabular-nums">{formatBerlinDateTime(report.createdAt)}</TableCell>
            <TableCell>
              <ReportStatusBadge status={report.status} />
            </TableCell>
            <TableCell className="max-w-0">
              <Description report={report} />
            </TableCell>
            <TableCell className="max-w-0">
              <Answer report={report} />
            </TableCell>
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
