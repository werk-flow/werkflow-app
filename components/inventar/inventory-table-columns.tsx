import { Skeleton } from '@/components/ui/skeleton';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import {
  hiddenHeader,
  SkeletonList,
  SkeletonTable,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';

// One column definition for the item table and its route skeleton, so header
// count, alignment, and widths cannot drift apart (design canon: skeletons
// share the list's column definition).
export const INVENTORY_ITEM_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'name', header: 'Artikel', skeleton: <Skeleton className="h-4 w-44 max-w-full" /> },
  { id: 'type', header: 'Typ', skeleton: <Skeleton className="h-5 w-20 rounded-full" /> },
  { id: 'location', header: 'Lager', skeleton: <Skeleton className="h-4 w-28" /> },
  {
    id: 'onHand',
    header: 'Bestand',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'reserved',
    header: 'Reserviert',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'planned',
    header: 'Offen geplant',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  {
    id: 'available',
    header: 'Verfügbar',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  { id: 'status', header: 'Status', skeleton: <Skeleton className="h-5 w-20 rounded-full" /> },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    className: 'w-10',
    skeleton: <Skeleton className="size-8" />,
  },
];

/** The articles while they load: cards on a phone, the table from the tablet on. */
export function InventoryItemsSkeleton() {
  return (
    <>
      <SkeletonList className="md:hidden">
        <div className="min-w-0 flex-1 space-y-1">
          <Skeleton className="my-0.5 h-4 w-2/3" />
          <Skeleton className="my-0.5 h-3 w-1/2" />
          <Skeleton className="my-0.5 h-3 w-3/4" />
        </div>
        <IconButtonSkeleton />
      </SkeletonList>
      <SkeletonTable columns={INVENTORY_ITEM_COLUMNS} className="hidden overflow-hidden bg-card md:block" />
    </>
  );
}
