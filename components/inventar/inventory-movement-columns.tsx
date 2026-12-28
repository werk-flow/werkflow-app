import type { ReactElement, ReactNode } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Table, TableBody, TableCell } from '@/components/ui/table';
import { ArrowRightLeft, UserRound, CalendarRange } from 'lucide-react';
import { LinkNumber } from './link-number';
import { ITEM_FILTERS, InventoryPhoneList } from './inventory-parts';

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
const INVENTORY_MOVEMENT_COLUMNS: readonly SkeletonColumn[] = [
  { id: 'createdAt', header: 'Zeitpunkt', skeleton: <Skeleton className="h-4 w-16" /> },
  {
    id: 'item',
    header: 'Artikel',
    className: 'sticky left-0 min-w-32 bg-background',
    skeleton: <Skeleton className="h-4 w-16" />,
  },
  { id: 'from', header: 'Von', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'to', header: 'Nach', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'movementType', header: 'Bewegung', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'before', header: 'Vorher', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'delta', header: 'Menge', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'after', header: 'Danach', numeric: true, skeleton: MOVEMENT_QUANTITY_CELL },
  { id: 'person', header: 'Person', skeleton: <Skeleton className="h-4 w-16" /> },
  { id: 'reason', header: 'Grund', skeleton: <Skeleton className="h-4 w-16" /> },
];

export function MovementTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list scrollLabel="Bewegungen" className="max-2xl:[&_tr>:is(td,th)]:px-1.5">
        <ColumnsTableHeader columns={INVENTORY_MOVEMENT_COLUMNS} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

/** A row keeps its article in view beside the quantities, even when the reason fills several lines. */
export function MovementTextCell({
  column,
  children,
}: {
  column: 'item' | 'place' | 'person' | 'reason';
  children: ReactNode;
}) {
  const styles = {
    item: 'sticky left-0 max-w-56 bg-background font-semibold break-words',
    place: 'text-muted-foreground break-words',
    person: 'max-w-40 break-words',
    reason: 'max-w-56 break-words',
  };
  return (
    <TableCell identity={column === 'item'} className={styles[column]}>
      {children}
    </TableCell>
  );
}

/** A work number stays intact. A title in its place can wrap at spaces. */
export function MovementWorkLabel({ label, dot = false }: { label: string; dot?: boolean }) {
  const suffix = dot ? '\u00a0·' : '';
  return (
    <span className="inline-block md:w-44">
      {label
        .split(/(\s+)/)
        .map((part, index) => (part.includes('-') ? <LinkNumber key={index}>{part}</LinkNumber> : part))}
      {suffix}
    </span>
  );
}

export function StockChange({ before, after }: { before: string; after: string }) {
  return (
    <span className="tabular-nums">
      <span className="inline-block">Vorher {before}</span> ·{' '}
      <span className="inline-block">Danach {after}</span>
    </span>
  );
}

/** The movements while they load: rows on a phone, the table from the tablet on. */
export function InventoryMovementsSkeleton(): ReactElement {
  return (
    <>
      <InventoryPhoneList label="Bewegungen">
        {Array.from({ length: 7 }, (_, index) => (
          <li key={index}>
            <ListResultSkeleton
              status={<span className="h-5 w-16" />}
              subtitle=" "
              meta={<span className="h-16" />}
            />
          </li>
        ))}
      </InventoryPhoneList>
      <MovementTable>
        <SkeletonRows columns={INVENTORY_MOVEMENT_COLUMNS} rows={9} />
      </MovementTable>
    </>
  );
}
