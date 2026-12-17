'use client';

import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import { SERVICE_CASE_COLUMNS } from '@/components/service/service-case-list-content';
import { ServiceCaseListBar } from '@/components/service/service-list-bars';
import { SERVICE_SUBPAGES } from '@/components/service/service-subpages';
import { DetailColumns } from '@/components/shared/detail-columns';
import { ListSubpageSkeleton } from '@/components/shared/list-subpage';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable } from '@/components/ui/skeleton-table';

// Content-only skeletons: the service layout keeps the h1 and the area nav on
// screen, so these mirror what a subpage renders below it. Client module
// because the column definitions live in the client list components.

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

export function ServiceCaseDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Servicefall wird geladen">
      <span className="sr-only">Servicefall wird geladen.</span>
      <div className="space-y-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-5 w-56 max-w-full" />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <DetailColumns layout="main-and-aside">
        <div className="min-w-0 space-y-6">
          <Skeleton className="h-32 rounded-lg" />
          <Skeleton className="h-48 rounded-lg" />
          <ContextualDocumentsSkeleton
            description="Dokumente werden aus der zentralen Ablage verknüpft. Es entsteht keine Dateikopie."
            canUpload
            canAttach
          />
          <Skeleton className="h-32 rounded-lg" />
          <Skeleton className="h-32 rounded-lg" />
          <Skeleton className="h-48 rounded-lg" />
        </div>
        <Skeleton className="h-72 rounded-lg" />
      </DetailColumns>
    </div>
  );
}
