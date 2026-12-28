import type { ReactNode } from 'react';

import { ListRow, type ListRowVariant } from '@/components/ui/list-row';
import { SortableTableHead } from '@/components/ui/sortable-table-head';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type TableRowInteractive,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

/**
 * Skeletons that share their shape with the table they stand in for. A list
 * component exports its column definition once and renders both its rows and
 * `SkeletonRows` from it, so header count, cell count, responsive breakpoints
 * and hover behavior cannot drift apart (design canon, 2026-09-03). The
 * Dokumente skeleton was the hand-built proof of the idea; this is the
 * structural version.
 */
export interface SkeletonColumn<Column extends string = string> {
  sort?: readonly { label: ReactNode; column: Column }[];
  action?: boolean;
  id: string;
  header: ReactNode;
  /** Classes on both `<th>` and `<td>`: widths and responsive visibility. */
  className?: string;
  /** A number column: right-aligned tabular figures on both `<th>` and `<td>` (`TableCell numeric`). */
  numeric?: boolean;
  /** Placeholder content; defaults to one text bar. */
  skeleton?: ReactNode;
}

const DEFAULT_CELL = <Skeleton className="h-4 w-24" />;
const NUMBER_CELL = <Skeleton className="ml-auto h-4 w-24" />;

/**
 * The header of a column without a visible title (row actions, selection,
 * expand): screen readers still hear what the column holds. An empty header
 * cell fails axe's empty-table-header rule; `lib/ui/table-headers.test.ts`
 * refuses `header: null` and `header: ''`.
 */
export function hiddenHeader(label: string): ReactNode {
  return <span className="sr-only">{label}</span>;
}

function columnClass(column: SkeletonColumn) {
  return cn(column.action && 'w-11', column.className);
}

/** The loaded table and its placeholder keep the same columns. */
export function ColumnsTableHeader<Column extends string>({
  columns,
  sort,
}: {
  columns: readonly SkeletonColumn<Column>[];
  sort?: { currentColumn: Column; currentDirection: 'asc' | 'desc'; onSort: (column: Column) => void };
}) {
  return (
    <TableHeader>
      <TableRow>
        {columns.map((column) =>
          sort && column.sort?.length ? (
            <SortableTableHead
              key={column.id}
              className={columnClass(column)}
              numeric={column.numeric}
              {...sort}
              targets={column.sort}
            />
          ) : (
            <TableHead key={column.id} className={columnClass(column)} numeric={column.numeric}>
              {column.sort && column.sort.length > 1 ? (
                // Short placeholder cells give the table no hint how wide a group of sort targets is.
                <div style={{ minWidth: 'max-content' }}>{column.header}</div>
              ) : (
                column.header
              )}
            </TableHead>
          ),
        )}
      </TableRow>
    </TableHeader>
  );
}

/**
 * A list's table from the tablet width on; phones show the same entries as rows. The live rows and their
 * placeholders stand in the same frame, so both share one set of column widths.
 */
export function ListTableFrame({
  columns,
  children,
}: {
  columns: readonly SkeletonColumn[];
  children: ReactNode;
}) {
  return (
    <div className="hidden md:block">
      <Table list>
        <colgroup>
          {columns.map((column, index) => (
            <col key={column.id} {...(index === 0 && { style: { width: '44%' } })} />
          ))}
        </colgroup>
        <ColumnsTableHeader columns={columns} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export function SkeletonRows({
  columns,
  rows = 8,
  interactive,
}: {
  columns: readonly SkeletonColumn[];
  rows?: number;
  interactive?: TableRowInteractive | undefined;
}) {
  return (
    <>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <TableRow key={rowIndex} skeleton interactive={interactive}>
          {columns.map((column) => (
            <TableCell key={column.id} className={columnClass(column)} numeric={column.numeric}>
              {column.skeleton === undefined
                ? column.numeric
                  ? NUMBER_CELL
                  : DEFAULT_CELL
                : column.skeleton}
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

export function SkeletonTable({
  columns,
  rows = 8,
  interactive,
  className,
}: {
  columns: readonly SkeletonColumn[];
  rows?: number;
  interactive?: TableRowInteractive | undefined;
  className?: string;
}) {
  return (
    <div className={cn('rounded-lg border', className)}>
      <Table>
        <ColumnsTableHeader columns={columns} />
        <TableBody>
          <SkeletonRows columns={columns} rows={rows} interactive={interactive} />
        </TableBody>
      </Table>
    </div>
  );
}

/** Mobile list placeholder built on `ListRow`, so its hover equals the loaded rows'. */
export function SkeletonList({
  variant,
  count = 6,
  interactive,
  className,
  children,
}: {
  count?: number;
  variant?: ListRowVariant;
  interactive?: boolean | undefined;
  className?: string;
  /** Row content; defaults to a title bar and a meta bar. */
  children?: ReactNode;
}) {
  return (
    <div className={cn(variant === 'plain' ? 'divide-y' : 'space-y-2', className)}>
      {Array.from({ length: count }, (_, index) => (
        <ListRow key={index} skeleton interactive={interactive} variant={variant ?? 'card'}>
          {children ?? (
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          )}
        </ListRow>
      ))}
    </div>
  );
}
