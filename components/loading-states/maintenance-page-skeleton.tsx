'use client';

import {
  MaintenanceHeader,
  MaintenanceHeaderButtons,
  MaintenanceVisitsSection,
} from '@/components/service/maintenance-page-parts';
import { MaintenanceDueListSkeleton } from '@/components/service/maintenance-lists';
import { ServiceReportListSkeleton } from '@/components/service/service-report-list-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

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
        <div className="flex h-9 w-fit max-w-full items-center gap-1 overflow-hidden rounded-md bg-muted p-0.5">
          <Skeleton className="bg-background h-8 w-28" />
          <Skeleton className="bg-background h-8 w-20" />
          <Skeleton className="bg-background h-8 w-28" />
          <Skeleton className="bg-background h-8 w-32" />
        </div>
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
