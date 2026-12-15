import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

import { PlainButton } from '@/components/ui/plain-button';
import { TableHead } from '@/components/ui/table';

/** A table column head that sorts its list: only the sorted column shows an arrow, with its direction. */
export function SortableTableHead<Column extends string>({
  label,
  column,
  currentColumn,
  currentDirection,
  onSort,
  className,
}: {
  label: ReactNode;
  column: Column;
  currentColumn: Column;
  currentDirection: 'asc' | 'desc';
  onSort: (column: Column) => void;
  className?: string | undefined;
}) {
  const isActive = currentColumn === column;
  return (
    <TableHead
      className={className}
      aria-sort={isActive ? (currentDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <PlainButton
        onClick={() => onSort(column)}
        className="-ml-1 flex items-center gap-1 rounded-sm px-1 py-0.5 transition-colors hover:text-foreground"
      >
        {label}
        {isActive ? (
          currentDirection === 'asc' ? (
            <ArrowUp className="size-3.5" />
          ) : (
            <ArrowDown className="size-3.5" />
          )
        ) : (
          // Only the sorted column shows an arrow; the others keep its room, so a new sort never shifts a header.
          <span aria-hidden="true" className="size-3.5" />
        )}
      </PlainButton>
    </TableHead>
  );
}
