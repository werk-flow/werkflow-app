'use client';

import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import {
  DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS,
  type AuftraegeColumnId,
} from '@/lib/jobs/auftraege-table-columns';
import { auftraegeColumns } from './unified-auftraege-columns';

// The org switch renders this on every page. Keep row menus and dialogs out of its imports.
export function AuftraegeTableSkeleton({
  count,
  standalone = false,
  showActions,
  visibleColumns = DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS,
}: {
  count: number;
  standalone?: boolean;
  showActions: boolean;
  visibleColumns?: AuftraegeColumnId[] | undefined;
}) {
  const columns = auftraegeColumns(visibleColumns, showActions);
  return (
    <div className={standalone ? '@container' : undefined}>
      <div className={standalone ? 'divide-y @3xl:hidden' : 'divide-y md:hidden'}>
        {Array.from({ length: count }, (_, index) => (
          <ListResultSkeleton
            key={index}
            subtitle="Kunde"
            status={<Skeleton className="h-[22px] w-20" />}
            meta="Datum"
            link={{ href: '#' }}
            actions={showActions}
          />
        ))}
      </div>
      <div className={standalone ? 'hidden @3xl:block' : 'hidden md:block'}>
        <Table list>
          <ColumnsTableHeader columns={columns} />
          <TableBody>
            <SkeletonRows columns={columns} rows={count} interactive />
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
