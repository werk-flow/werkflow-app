'use client';

import { Skeleton } from '@/components/ui/skeleton';
import { SearchableListSkeleton } from '@/components/shared/searchable-list-skeleton';
import { PACKAGE_COLUMNS } from './leistungspakete-columns';

// Content-only skeletons: the Angebote layout keeps the h1 and the area nav
// on screen. Client module because the columns live in the client table.

/** Toolbar, count and rows. Loaded rows open their Paket, so skeleton rows hover too. */
export function PackageListSkeleton() {
  return <SearchableListSkeleton columns={PACKAGE_COLUMNS} />;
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
