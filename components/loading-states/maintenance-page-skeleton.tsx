'use client';

import {
  MaintenanceHeader,
  MaintenanceHeaderButtons,
  MaintenanceVisitsSection,
} from '@/components/service/maintenance-page-parts';
import { MaintenanceDueListSkeleton } from '@/components/service/maintenance-due-list';
import { ServiceReportListSkeleton } from '@/components/service/service-report-list-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';

/**
 * Search, the in-page tabs, and the due list. Due rows carry their own
 * action buttons and do nothing on click, so nothing here hovers.
 */
export function MaintenanceContentSkeleton() {
  return (
    <>
      <Skeleton className="h-9 w-full" />
      <div className="space-y-4">
        <span role="status" className="sr-only">
          Wartung wird geladen.
        </span>
        <TabStripSkeleton labels={['Fälligkeiten', 'Pläne', 'Verträge', 'Abrechnung']} />
        <MaintenanceDueListSkeleton />
      </div>
    </>
  );
}

export function MaintenancePageSkeleton() {
  return (
    <div className="space-y-6">
      <MaintenanceHeader actions={<MaintenanceHeaderButtons />} />
      <MaintenanceContentSkeleton />
      <MaintenanceVisitsSection>
        <ServiceReportListSkeleton />
      </MaintenanceVisitsSection>
    </div>
  );
}
