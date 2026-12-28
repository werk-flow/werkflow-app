'use client';

import { SERVICE_CASE_COLUMNS } from '@/components/service/service-case-list-content';
import { ServiceCaseListBar } from '@/components/service/service-list-bars';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable } from '@/components/ui/skeleton-table';

/** Filter strip and rows. Loaded rows are links, so skeleton rows hover too. */
export function ServiceCaseListSkeleton() {
  return (
    <>
      <ServiceCaseListBar
        search={
          <>
            <span role="status" className="sr-only">
              Servicefälle werden geladen.
            </span>
            <Skeleton className="h-9 w-full" />
          </>
        }
        status={<Skeleton className="h-9 w-full" />}
      />
      <SkeletonList interactive className="md:hidden" />
      <SkeletonTable columns={SERVICE_CASE_COLUMNS} interactive className="hidden md:block" />
    </>
  );
}

export function ServiceCasesPageSkeleton() {
  return (
    <ListSubpageSkeleton copy={SERVICE_SUBPAGES.cases}>
      <ServiceCaseListSkeleton />
    </ListSubpageSkeleton>
  );
}
