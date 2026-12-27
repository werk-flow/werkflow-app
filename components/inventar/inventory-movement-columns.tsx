import type { ReactElement } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList, SkeletonTable, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { cn } from '@/lib/utils';

const MOVEMENT_QUANTITY_CELL = <Skeleton className="ml-auto h-4 w-12" />;

// Shared by the history and its loading screen, so the loading screen keeps the
// layout of the data. Rows do nothing on click and do not hover.
export const INVENTORY_MOVEMENT_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'createdAt', header: 'Zeitpunkt', skeleton: <Skeleton className="h-4 w-28" /> },
  { id: 'item', header: 'Artikel', skeleton: <Skeleton className="h-4 w-40 max-w-full" /> },
  { id: 'from', header: 'Von', skeleton: <Skeleton className="h-4 w-24" /> },
  { id: 'to', header: 'Nach', skeleton: <Skeleton className="h-4 w-24" /> },
  { id: 'movementType', header: 'Bewegung', skeleton: <Skeleton className="h-4 w-24" /> },
  { id: 'before', header: 'Vorher', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'delta', header: 'Menge', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'after', header: 'Danach', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'person', header: 'Person', skeleton: <Skeleton className="h-4 w-24" /> },
  { id: 'reason', header: 'Grund', skeleton: <Skeleton className="h-4 w-32" /> },
];

export const MOVEMENT_DATE_WIDTH = 'col-span-2 min-w-0 sm:col-span-1 lg:w-44';

// Search, Lager, movement and person, then the two dates, as wide as the controls.
const FILTER_WIDTHS = [
  'col-span-2 lg:w-64',
  'lg:w-44',
  'lg:w-52',
  'col-span-2 lg:w-48',
  MOVEMENT_DATE_WIDTH,
  MOVEMENT_DATE_WIDTH,
];

/** The movements while they load: the filters, then cards on a phone and the table from the tablet on. */
export function InventoryMovementsSkeleton(): ReactElement {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
        {FILTER_WIDTHS.map((width, index) => (
          <Skeleton key={index} className={cn('h-9', width)} />
        ))}
      </div>
      <SkeletonList count={6} className="md:hidden">
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      </SkeletonList>
      <SkeletonTable columns={INVENTORY_MOVEMENT_COLUMNS} rows={6} className="hidden md:block" />
    </div>
  );
}
