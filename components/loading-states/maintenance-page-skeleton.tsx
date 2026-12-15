'use client';

import { ServiceToolbarSkeleton } from '@/components/loading-states/service-cases-page-skeleton';
import { MaintenanceDueListSkeleton } from '@/components/service/maintenance-lists';
import { ServiceReportListSkeleton } from '@/components/service/service-report-list-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Search, the three in-page tabs, and the due list. Due rows carry their own
 * action buttons and do nothing on click, so nothing here hovers.
 */
export function MaintenanceContentSkeleton() {
  return (
    <>
      <Skeleton className="h-9 w-full" />
      <div className="space-y-4">
        <div className="inline-flex h-9 items-center gap-1 rounded-md bg-muted p-0.5">
          <Skeleton className="bg-background h-8 w-28" />
          <Skeleton className="bg-background h-8 w-20" />
          <Skeleton className="bg-background h-8 w-32" />
        </div>
        <MaintenanceDueListSkeleton />
      </div>
    </>
  );
}

export function MaintenancePageSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Wartung wird geladen">
      <span className="sr-only">Wartung wird geladen.</span>
      <ServiceToolbarSkeleton
        actions={
          <div className="flex gap-2">
            <Skeleton className="h-9 w-44" />
            <Skeleton className="h-9 w-48" />
          </div>
        }
      />
      <MaintenanceContentSkeleton />
      <div className="space-y-3">
        <Skeleton className="h-6 w-64" />
        <ServiceReportListSkeleton />
      </div>
    </div>
  );
}
