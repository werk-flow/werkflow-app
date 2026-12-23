import type { ReactNode } from 'react';
import { OwnProblemReportListSkeleton } from '@/components/problem-reports/own-problem-report-columns';
import { ListPage } from '@/components/shared/list-page';

export function MeldungenFrame({ children }: { children: ReactNode }) {
  return (
    <ListPage
      title="Meine Meldungen"
      summary="Was du dem WerkFlow-Support gemeldet hast, mit Stand und Antwort."
    >
      {children}
    </ListPage>
  );
}

export function MeldungenPageSkeleton() {
  return (
    <MeldungenFrame>
      <OwnProblemReportListSkeleton />
    </MeldungenFrame>
  );
}
