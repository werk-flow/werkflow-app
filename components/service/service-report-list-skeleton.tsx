import type { ReactElement } from 'react';

import {
  MaintenanceRowsSkeleton,
  TWO_LINES,
  type MaintenanceColumn,
} from '@/components/service/maintenance-rows';
import { ListPaginationSkeleton } from '@/components/shared/list-pagination';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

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
      <MaintenanceRowsSkeleton columns={VISIT_COLUMNS} rows={3} action={CREATE_REPORT} />
      <ListPaginationSkeleton />
    </>
  );
}
