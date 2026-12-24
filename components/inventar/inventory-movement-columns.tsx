import type { ReactElement } from 'react';

import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { ITEM_COLUMN_CLASS } from './inventory-table-columns';

const TEXT = <Skeleton className="h-4 w-24" />;
const AMOUNT = <Skeleton className="ml-auto h-4 w-12" />;

// Below 1536 px „Vorher“ and „Danach“ stand below „Menge“ and „Grund“ below
// the article, so every fact of a row is in sight without scrolling sideways.
export const INVENTORY_MOVEMENT_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'createdAt', header: 'Zeitpunkt', skeleton: <Skeleton className="h-4 w-28" /> },
  {
    id: 'item',
    header: 'Artikel',
    className: 'min-w-40',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-36 max-w-full" />
        <Skeleton className={cn('h-3 w-28 max-w-full', ITEM_COLUMN_CLASS.withoutOwnColumn)} />
      </div>
    ),
  },
  { id: 'from', header: 'Von', className: 'min-w-32', skeleton: TEXT },
  { id: 'to', header: 'Nach', className: 'min-w-32', skeleton: TEXT },
  { id: 'movementType', header: 'Bewegung', skeleton: TEXT },
  {
    id: 'before',
    header: 'Vorher',
    numeric: true,
    className: ITEM_COLUMN_CLASS.wideOnly,
    skeleton: AMOUNT,
  },
  {
    id: 'delta',
    header: 'Menge',
    numeric: true,
    skeleton: (
      <div className="space-y-1">
        {AMOUNT}
        <Skeleton className={cn('ml-auto h-3 w-24', ITEM_COLUMN_CLASS.withoutOwnColumn)} />
      </div>
    ),
  },
  {
    id: 'after',
    header: 'Danach',
    numeric: true,
    className: ITEM_COLUMN_CLASS.wideOnly,
    skeleton: AMOUNT,
  },
  { id: 'person', header: 'Person', className: 'min-w-32', skeleton: TEXT },
  {
    id: 'reason',
    header: 'Grund',
    className: ITEM_COLUMN_CLASS.wideOnly,
    skeleton: <Skeleton className="h-4 w-32" />,
  },
];

/** The movements while they load: rows on a phone, the table from the tablet on. */
export function InventoryMovementsSkeleton(): ReactElement {
  return (
    <>
      <ListPageRows composed>
        {Array.from({ length: 7 }, (_, index) => (
          <ListResultSkeleton
            key={index}
            status={<span className="h-5 w-16" />}
            subtitle=" "
            meta={<span className="h-16" />}
          />
        ))}
      </ListPageRows>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={INVENTORY_MOVEMENT_COLUMNS} />
          <TableBody>
            <SkeletonRows columns={INVENTORY_MOVEMENT_COLUMNS} rows={9} />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
