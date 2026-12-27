import type { ReactElement } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Table, TableBody } from '@/components/ui/table';
import { ArrowRightLeft, UserRound, CalendarRange } from 'lucide-react';
import { ITEM_FILTERS } from './inventory-parts';

const ANY = { value: 'Alle', fields: () => null };
export const MOVEMENT_FILTERS = {
  location: ITEM_FILTERS.location,
  kind: { label: 'Bewegung', icon: ArrowRightLeft, ...ANY },
  person: { label: 'Person', icon: UserRound, ...ANY },
  period: { label: 'Zeitraum', icon: CalendarRange, ...ANY },
};

const MOVEMENT_QUANTITY_CELL = <Skeleton className="ml-auto h-4 w-8" />;

// Shared by the history and its loading screen, so the loading screen keeps the
// layout of the data. Rows do nothing on click and do not hover.
export const INVENTORY_MOVEMENT_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'createdAt', header: 'Zeitpunkt', skeleton: <Skeleton className="h-4 w-16" /> },
  {
    id: 'item',
    header: 'Artikel',
    className: 'sticky left-0 min-w-32 bg-background',
    skeleton: <Skeleton className="h-4 w-16" />,
  },
  { id: 'from', header: 'Von', className: 'min-w-24.5', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'to', header: 'Nach', className: 'min-w-24.5', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'movementType', header: 'Bewegung', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'before', header: 'Vorher', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'delta', header: 'Menge', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'after', header: 'Danach', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'person', header: 'Person', className: 'min-w-24.5', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'reason', header: 'Grund', className: 'min-w-24.5', skeleton: <Skeleton className="h-4 w-16" /> },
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
