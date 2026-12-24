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

// One column definition for the item table and its route skeleton, so header
// count, alignment, and widths cannot drift apart (design canon: skeletons
// share the list's column definition).
export const INVENTORY_ITEM_COLUMNS: readonly SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Artikel',
    className: 'min-w-44',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-38 max-w-full" />
        <Skeleton className="h-3 w-28 max-w-full" />
      </div>
    ),
  },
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
            status={<span className="h-5.5 w-21" />}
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
