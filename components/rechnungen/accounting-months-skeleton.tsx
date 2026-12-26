import type { ReactNode } from 'react';

import { ListContentFrame, ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { ACCOUNTING_MONTHS_HEAD } from './invoice-area';

const columns: readonly SkeletonColumn[] = [
  {
    id: 'month',
    header: 'Monat',
    skeleton: (
      <div className="grid gap-1">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-24" />
      </div>
    ),
  },
  { id: 'state', header: 'Status', className: 'w-40', skeleton: <Skeleton className="h-5 w-24" /> },
  { id: 'since', header: 'Seit', className: 'w-32' },
  {
    id: 'count',
    header: 'Belege',
    className: 'w-24',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-8" />,
  },
  { id: 'sum', header: 'Summe brutto', className: 'w-36', numeric: true },
];

export function AccountingMonthsTable({ children }: { children: ReactNode }) {
  return (
    <div className="hidden md:block">
      <Table list scrollLabel="Übergaben">
        <ColumnsTableHeader columns={columns} />
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export function AccountingMonthsSkeleton() {
  return (
    <ListContentFrame
      results={{
        kind: 'loading',
        skeleton: (
          <div role="status" aria-label="Übergaben werden geladen">
            <ListPageRows composed>
              {Array.from({ length: 6 }, (_, index) => (
                <ListResultSkeleton
                  key={index}
                  status={<span className="h-5 w-24" />}
                  meta={<span className="h-4" />}
                />
              ))}
            </ListPageRows>
            <AccountingMonthsTable>
              <SkeletonRows columns={columns} />
            </AccountingMonthsTable>
          </div>
        ),
      }}
    />
  );
}

export function AccountingMonthsPageSkeleton() {
  return (
    <ListPageSkeleton {...ACCOUNTING_MONTHS_HEAD} summary={null}>
      <AccountingMonthsSkeleton />
    </ListPageSkeleton>
  );
}
