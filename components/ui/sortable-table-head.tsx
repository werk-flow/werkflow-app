import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

import { PlainButton } from '@/components/ui/plain-button';
import { TableHead } from '@/components/ui/table';

/** A table column head that sorts its list: only the sorted column shows an arrow, with its direction. */
export function SortableTableHead<Column extends string>({
  label,
  column,
  ...props
}: Sort<Column> & { label: ReactNode; column: Column }) {
  return <SortGroup {...props} targets={[{ label, column }]} />;
}

type Sort<Column extends string> = {
  currentColumn: Column;
  currentDirection: 'asc' | 'desc';
  onSort: (column: Column) => void;
  className?: string | undefined;
};

/** One column can group several separately focusable sort targets, e.g. title and number. */
export function SortGroup<Column extends string>({
  targets,
  currentColumn,
  currentDirection,
  onSort,
  className,
  numeric,
}: Sort<Column> & {
  targets: readonly { label: ReactNode; column: Column }[];
  numeric?: boolean | undefined;
}) {
  const active = targets.some(({ column }) => column === currentColumn);
  return (
    <TableHead
      className={className}
      numeric={numeric}
      aria-sort={active ? (currentDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <div
        className={
          targets.length === 1 && !numeric
            ? 'contents'
            : numeric
              ? 'flex justify-end gap-2'
              : 'flex flex-wrap gap-2'
        }
      >
        {targets.map(({ label, column }) => (
          <PlainButton
            key={column}
            aria-description={
              targets.length > 1 && currentColumn === column
                ? currentDirection === 'asc'
                  ? 'Aufsteigend sortiert'
                  : 'Absteigend sortiert'
                : undefined
            }
            onClick={() => onSort(column)}
            className={cn(
              '-ml-1 flex items-center gap-1 rounded-sm px-1 py-0.5 transition-colors hover:text-foreground',
              currentColumn === column && 'text-foreground',
            )}
          >
            {label}
            {currentColumn === column ? (
              currentDirection === 'asc' ? (
                <ArrowUp className="size-3.5" />
              ) : (
                <ArrowDown className="size-3.5" />
              )
            ) : (
              <span aria-hidden="true" className="size-3.5" />
            )}
          </PlainButton>
        ))}
      </div>
    </TableHead>
  );
}
