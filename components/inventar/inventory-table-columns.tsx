import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ColumnsTableHeader,
  hiddenHeader,
  SkeletonRows,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { cn } from '@/lib/utils';

// One column definition for the item table and its route skeleton, so header
// count, alignment, and widths cannot drift apart (design canon: skeletons
// share the list's column definition).
// Below 1536 px „Typ“ and „Reserviert“ leave their columns: the type stands
// before the article's numbers and the reserved amount below „Bestand“, so
// „Verfügbar“ and „Status“ stay in sight.
export const ITEM_COLUMN_CLASS = {
  wideOnly: 'hidden 2xl:table-cell',
  withoutOwnColumn: '2xl:hidden',
  location: 'w-1/4 wrap-anywhere 2xl:w-auto',
  onHand: 'min-w-32 2xl:min-w-auto',
  available: 'min-w-24.5 2xl:min-w-auto',
} as const;

export const INVENTORY_ITEM_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Artikel',
    className: 'w-11/50 min-w-40 2xl:w-auto',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-36 max-w-full" />
        <Skeleton className={cn('h-4 w-24', ITEM_COLUMN_CLASS.withoutOwnColumn)} />
        <Skeleton className="h-3 w-28 max-w-full" />
      </div>
    ),
  },
  {
    id: 'type',
    header: 'Typ',
    className: ITEM_COLUMN_CLASS.wideOnly,
    skeleton: <Skeleton className="h-5 w-20 rounded-full" />,
  },
  {
    id: 'location',
    header: 'Lager',
    className: ITEM_COLUMN_CLASS.location,
    skeleton: <Skeleton className="h-4 w-28" />,
  },
  {
    id: 'onHand',
    header: 'Bestand',
    numeric: true,
    className: ITEM_COLUMN_CLASS.onHand,
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="ml-auto h-4 w-16" />
        <Skeleton className={cn('ml-auto h-3 w-24', ITEM_COLUMN_CLASS.withoutOwnColumn)} />
      </div>
    ),
  },
  {
    id: 'reserved',
    header: 'Reserviert',
    numeric: true,
    className: ITEM_COLUMN_CLASS.wideOnly,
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
    className: ITEM_COLUMN_CLASS.available,
    skeleton: <Skeleton className="ml-auto h-4 w-16" />,
  },
  { id: 'status', header: 'Status', skeleton: <Skeleton className="h-5 w-20 rounded-full" /> },
  {
    id: 'actions',
    header: hiddenHeader('Aktionen'),
    action: true,
    skeleton: (
      <div className="flex size-9 items-center justify-center">
        <Skeleton className="size-4" />
      </div>
    ),
  },
];

/** The articles while they load: rows on a phone, the table from the tablet on. */
export function InventoryItemsSkeleton() {
  return (
    <>
      <ListPageRows composed>
        {Array.from({ length: 7 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="w-20 py-0.75 text-xs">Status</span>}
            subtitle=" "
            meta={<span className="h-4" />}
            actions
          />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={INVENTORY_ITEM_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={INVENTORY_ITEM_COLUMNS} rows={9} />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
