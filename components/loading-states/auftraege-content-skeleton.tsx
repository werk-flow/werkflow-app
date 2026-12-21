'use client';

import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import {
  ACTIVE_FILTER_OPTIONS,
  STATUS_PILL_CLASS,
  activeSectionFrame,
  filterBarRow,
} from '@/components/auftraege/list/active-section-frame';
import { AuftraegeTableSkeleton } from '@/components/auftraege/list/unified-auftraege-table-skeleton';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * The controls carry the field worker's touch size, so the box fits that role's page on the phone too.
 * A client component: the route carries its name, not its whole markup a second time.
 */
export function AuftraegeContentSkeleton() {
  return activeSectionFrame({
    title: <Skeleton className="h-6 w-64 max-w-full sm:h-7" />,
    refresh: (
      <ButtonSkeleton variant="ghost" size="icon" className="shrink-0">
        <RefreshCw />
      </ButtonSkeleton>
    ),
    statusFilters: ACTIVE_FILTER_OPTIONS.map((option) => (
      // The hidden label and a one-digit count give each filter its width; the en space is as wide as their gap.
      <Skeleton
        key={option.value}
        className={cn(FIELD_WORKER_TARGET_CLASS, STATUS_PILL_CLASS, 'border-transparent')}
      >
        <span className="invisible">{`${option.label}\u20020`}</span>
      </Skeleton>
    )),
    filterBar: filterBarRow({
      search: <Skeleton className={cn(FIELD_WORKER_TARGET_CLASS, 'h-9 w-full')} />,
      toggle: (
        <ButtonSkeleton variant="outline" className="shrink-0 gap-1.5">
          <SlidersHorizontal />
          <span className="sr-only sm:not-sr-only">Filter</span>
        </ButtonSkeleton>
      ),
    }),
    entries: <AuftraegeTableSkeleton count={5} showActions />,
  });
}
