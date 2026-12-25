import { OwnProblemReportListSkeleton } from '@/components/problem-reports/own-problem-report-columns';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';

export const MELDUNGEN_HEADER = {
  title: 'Meine Meldungen',
  summary: 'Was du dem WerkFlow-Support gemeldet hast, mit Stand und Antwort.',
};

export function MeldungenPageSkeleton() {
  return (
    <ListPageSkeleton title={MELDUNGEN_HEADER.title} summary={MELDUNGEN_HEADER.summary}>
      <OwnProblemReportListSkeleton />
    </ListPageSkeleton>
  );
}
