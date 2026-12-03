'use client';

import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable } from '@/components/ui/skeleton-table';
import { PACKAGE_COLUMNS } from './leistungspakete-columns';

// Content-only skeletons: the Angebote layout keeps the h1 and the area nav
// on screen. Client module because the columns live in the client table.

/** Toolbar, count and rows. Loaded rows open their Paket, so skeleton rows hover too. */
export function PackageListSkeleton() {
  return (
    <>
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-8 w-full sm:w-48" />
          <Skeleton className="h-8 w-full sm:max-w-xs" />
        </div>
        <Skeleton className="h-4 w-24" />
      </div>
      <SkeletonList interactive className="md:hidden" />
      <SkeletonTable columns={PACKAGE_COLUMNS} interactive className="hidden md:block" />
    </>
  );
}

export function PackagePageSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Leistungspakete werden geladen">
      <span className="sr-only">Leistungspakete werden geladen.</span>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-48" />
      </div>
      <PackageListSkeleton />
    </div>
  );
}
