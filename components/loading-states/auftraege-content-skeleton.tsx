'use client';

import {
  ACTIVE_FILTER_OPTIONS,
  STATUS_PILL_CLASS,
  activeSectionFrame,
  filterBarRow,
} from '@/components/auftraege/list/active-section-frame';
import { AuftraegeTableSkeleton } from '@/components/auftraege/list/unified-auftraege-table-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { BUTTON_VARIANTS } from '@/components/ui/button';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { cn } from '@/lib/utils';

/**
 * The controls carry the field worker's touch size, so the box fits that role's page on the phone too.
 * A client component: the route carries its name, not its whole markup a second time.
 * The page passes the person's saved columns. The first frame comes before that read, so it shows the defaults.
 */
export function AuftraegeContentSkeleton({
  visibleColumns,
}: {
  visibleColumns?: AuftraegeColumnId[] | undefined;
}) {
  const { activeOrg } = useOrganization();
  return activeSectionFrame({
    title: <Skeleton className="h-6 w-64 max-w-full sm:h-7" />,
    refresh: <IconButtonSkeleton />,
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
      toggle: <Skeleton className={cn(BUTTON_VARIANTS.size.default, 'w-10 shrink-0 sm:w-20')} />,
    }),
    entries: (
      <AuftraegeTableSkeleton
        count={5}
        showActions={!activeOrg || canDoOfficeWork(activeOrg.role)}
        visibleColumns={visibleColumns}
      />
    ),
  });
}
