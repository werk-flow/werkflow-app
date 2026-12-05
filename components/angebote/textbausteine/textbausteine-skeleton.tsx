'use client';

import { SearchableListSkeleton } from '@/components/shared/searchable-list-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TEXT_BLOCK_COLUMNS } from './textbausteine-columns';

// Content-only skeletons: the Angebote layout keeps the h1 and the area nav
// on screen. Client module because the columns live in the client table.

/** Toolbar, count and rows. Loaded rows open their Textbaustein, so skeleton rows hover too. */
export function TextBlockListSkeleton() {
  return <SearchableListSkeleton columns={TEXT_BLOCK_COLUMNS} />;
}

export function TextBlockPageSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Textbausteine werden geladen">
      <span className="sr-only">Textbausteine werden geladen.</span>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-44" />
      </div>
      <TextBlockListSkeleton />
    </div>
  );
}
