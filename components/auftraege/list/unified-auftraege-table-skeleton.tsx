'use client';

import { ListResultRow } from '@/components/shared/list-rows';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';
import { auftraegeColumns } from './unified-auftraege-columns';

// The org switch renders this on every page. Keep row menus and dialogs out of its imports.
export function AuftraegeTableSkeleton({ count, showActions }: { count: number; showActions: boolean }) {
  const columns = auftraegeColumns(DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS, showActions);
  return (
    <>
      <div className="divide-y md:hidden">
        {Array.from({ length: count }, (_, index) => (
          <ListResultRow
            key={index}
            loading
            title=""
            subtitle="Kunde"
            status={<Skeleton className="h-[22px] w-20" />}
            meta="Datum"
            link={{ href: '#' }}
            actions={showActions}
          />
        ))}
      </div>
      <div className="hidden md:block">
        <Table list>
          <ColumnsTableHeader columns={columns} />
          <TableBody>
            <SkeletonRows columns={columns} rows={count} interactive />
          </TableBody>
        </Table>
      </div>
    </>
  );
}
