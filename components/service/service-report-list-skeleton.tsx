import type { ReactElement } from 'react';

import { MaintenanceRows, type MaintenanceColumn } from '@/components/service/maintenance-rows';
import { ListPaginationSkeleton } from '@/components/shared/list-pagination';
import { ListResultRow } from '@/components/shared/list-rows';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonRows } from '@/components/ui/skeleton-table';

const TWO_LINES = (
  <>
    <Skeleton className="h-4 w-40 max-w-full" />
    <Skeleton className="mt-1 h-3 w-24 max-w-full" />
  </>
);

const CREATE_REPORT = (
  <ButtonSkeleton size="sm" variant="outline">
    Servicebericht erstellen
  </ButtonSkeleton>
);

/** The columns of the completed visits, for the loaded rows and their placeholders. */
export const VISIT_COLUMNS: readonly MaintenanceColumn[] = [
  { id: 'visit', header: 'Besuch', className: 'max-w-0', width: '10rem', skeleton: TWO_LINES },
  { id: 'plan', header: 'Plan & Anlage', className: 'max-w-0', width: '17%', skeleton: TWO_LINES },
  { id: 'client', header: 'Kunde & Auftrag', className: 'max-w-0', skeleton: TWO_LINES },
  { id: 'action', header: 'Aktion', className: 'max-w-0', width: '38%', skeleton: CREATE_REPORT },
];

/** The completed-visit rows of the Wartung page while they load: visit, plan, customer and the report action. */
export function ServiceReportListSkeleton(): ReactElement {
  return (
    <>
      <MaintenanceRows
        columns={VISIT_COLUMNS}
        stacked={[0, 1, 2].map((row) => (
          <div key={row}>
            <ListResultRow
              loading
              title=""
              status={<Skeleton className="h-5 w-16" />}
              subtitle=" "
              meta={<span>&nbsp;</span>}
            />
            <div className="py-3.5 pt-0">{CREATE_REPORT}</div>
          </div>
        ))}
      >
        <SkeletonRows columns={VISIT_COLUMNS} rows={3} />
      </MaintenanceRows>
      <ListPaginationSkeleton />
    </>
  );
}
