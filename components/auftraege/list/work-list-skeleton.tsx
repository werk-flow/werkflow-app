'use client';

import { SlidersHorizontal } from 'lucide-react';

import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { filterBarRow } from './active-section-frame';
import { AuftraegeTableSkeleton } from './unified-auftraege-table-skeleton';
import { WorkStatusTabs } from './work-status-tabs';

/** The work of a customer or a person while the page loads. It loads no row menu and no dialog. */
export function WorkListSkeleton({ visibleColumns }: { visibleColumns?: AuftraegeColumnId[] }) {
  return (
    <div className="min-w-0 space-y-4">
      <WorkStatusTabs loading />
      <div className="min-w-0 space-y-2">
        {filterBarRow({
          search: <Skeleton className="h-9 w-full" />,
          toggle: (
            <ButtonSkeleton variant="outline">
              <SlidersHorizontal aria-hidden />
              <span className="hidden sm:inline">Filter</span>
            </ButtonSkeleton>
          ),
        })}
        <AuftraegeTableSkeleton count={5} showActions {...(visibleColumns && { visibleColumns })} />
      </div>
    </div>
  );
}
