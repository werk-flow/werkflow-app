import { Children, type ReactNode } from 'react';

import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { RecordRow } from './record-rows';

type TableLine = {
  id: string;
  title: string;
  amount: string;
  /** The muted lines below the title on a phone. An empty one is left out. */
  details?: readonly ReactNode[];
  /** The muted lines below the title in the table, whose columns say the rest. */
  second?: readonly ReactNode[];
  /** One for each column after the first. */
  cells: readonly { value: string; second?: string | null }[];
};

/** A name and its numbers, flush with the page on both sides. */
function tableColumns(headers: readonly string[]): readonly SkeletonColumn[] {
  return headers.map((header, index) =>
    index === 0
      ? {
          id: header,
          header,
          className: 'min-w-40 px-0',
          skeleton: (
            <div className="flex h-9 flex-col justify-center gap-1">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ),
        }
      : { id: header, header, numeric: true, ...(index === headers.length - 1 && { className: 'pr-0' }) },
  );
}

const LOADING_LINES = [0, 1];

/** Lines with several numbers: a table, on a phone one row each. Both, and their placeholders, come from here. */
export function RecordTable({
  label,
  headers,
  ...state
}: {
  label: string;
  headers: readonly string[];
} & ({ rows: readonly TableLine[]; loading?: never } | { loading: true; rows?: never })) {
  const columns = tableColumns(headers);
  return (
    <>
      <ul className="divide-y md:hidden" aria-label={label}>
        {state.loading
          ? LOADING_LINES.map((line) => (
              <li key={line}>
                <RecordRow kind="line" loading title="" details={headers.slice(1)} />
              </li>
            ))
          : state.rows.map(({ id, title, amount, details = [] }) => (
              <li key={id}>
                <RecordRow kind="line" title={title} amount={amount} details={details} />
              </li>
            ))}
      </ul>
      <div className="hidden md:block">
        <Table scrollLabel={`Tabelle: ${label}`}>
          <ColumnsTableHeader columns={columns} />
          <TableBody>
            {state.loading ? (
              <SkeletonRows columns={columns} rows={LOADING_LINES.length} />
            ) : (
              state.rows.map(({ id, title, second, cells }) => (
                <TableRow key={id}>
                  <TableCell className={cn(columns[0]?.className, 'wrap-anywhere')}>
                    <span className="font-semibold">{title}</span>
                    {Children.toArray(second).map((line, index) => (
                      <span key={index} className="block text-xs text-muted-foreground">
                        {line}
                      </span>
                    ))}
                  </TableCell>
                  {cells.map((cell, index) => (
                    <TableCell key={headers[index + 1]} numeric className={columns[index + 1]?.className}>
                      {cell.value}
                      {cell.second && (
                        <span className="block text-xs text-muted-foreground">{cell.second}</span>
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
