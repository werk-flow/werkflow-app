'use client';

import { useSearchParams } from 'next/navigation';

import {
  MaintenanceDueChipSkeleton,
  MaintenanceDueFilterSkeleton,
  MaintenanceDueListSkeleton,
} from '@/components/service/maintenance-due-list';
import { MaintenanceContentFrame, maintenanceFigures } from '@/components/service/maintenance-list-frame';
import { MaintenanceVisitsSection } from '@/components/service/maintenance-page-parts';
import { PAGER_LINE } from '@/components/service/maintenance-rows';
import {
  ServiceListCountSkeleton,
  ServicePreviewSkeleton,
  serviceSwitchSkeleton,
} from '@/components/service/service-list-frame';
import { MAINTENANCE_PLAN_ACTION } from '@/components/service/service-navigation';
import { ServiceReportListSkeleton } from '@/components/service/service-report-list-skeleton';
import { ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { MAINTENANCE_DUE_FILTER_PARAM } from '@/lib/maintenance/workspace-page';

/** The figures, the search with the tabs, and the due list, which a visit always opens with. */
export function MaintenanceContentSkeleton() {
  const narrowed = useSearchParams().has(MAINTENANCE_DUE_FILTER_PARAM);
  return (
    <>
      <ServiceListCountSkeleton />
      <MaintenanceContentFrame
        figures={maintenanceFigures({ totals: undefined, openCount: undefined })}
        filter={{
          phoneFilter: <ListFilterSheetSkeleton count={narrowed ? 1 : 0} />,
          filters: <MaintenanceDueFilterSkeleton />,
          chips: narrowed && <MaintenanceDueChipSkeleton />,
        }}
        results={{
          kind: 'loading',
          skeleton: (
            <>
              <span role="status" className="sr-only">
                Wartung wird geladen.
              </span>
              <MaintenanceDueListSkeleton />
            </>
          ),
        }}
        pagination={PAGER_LINE}
        detail={<ServicePreviewSkeleton meta facts={3} />}
      />
    </>
  );
}

export function MaintenancePageSkeleton() {
  return (
    <>
      <MaintenanceContentSkeleton />
      <MaintenanceVisitsSection>
        <ServiceReportListSkeleton />
      </MaintenanceVisitsSection>
    </>
  );
}

export const MaintenanceSwitchSkeleton = serviceSwitchSkeleton(
  MAINTENANCE_PLAN_ACTION,
  MaintenancePageSkeleton,
  <IconButtonSkeleton />,
);
