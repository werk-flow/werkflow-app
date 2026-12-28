import type { ReactNode } from 'react';

import { ListContentFrame, ListPageRows, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows, type SkeletonColumn } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { ACCOUNTING_MONTHS_HEAD } from './invoice-area';

export const OPEN_CHANGE_LABEL = 'Änderung offener Posten';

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
  { id: 'state', header: 'Status', className: 'w-42', skeleton: <Skeleton className="h-5 w-24" /> },
  { id: 'since', header: 'Seit', className: 'w-32' },
  {
    id: 'count',
    header: 'Belege',
    className: 'w-24',
    numeric: true,
    skeleton: <Skeleton className="ml-auto h-4 w-8" />,
  },
  { id: 'sum', header: OPEN_CHANGE_LABEL, className: 'w-48', numeric: true },
];

// Both layouts wait with the same months, so the note below stands where half a year of them leaves it.
const LOADING_ROWS = 6;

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

// The loading view names the settings without a link: a change of company can show it to a role that may not open them.
export function AccountingSettingsNote({ settings }: { settings: ReactNode }) {
  return (
    <p className="mt-6 text-action text-muted-foreground">
      Konten und Debitorennummern stehen in den {settings}.
    </p>
  );
}

function AccountingMonthsSkeleton() {
  return (
    <ListContentFrame
      results={{
        kind: 'loading',
        skeleton: (
          <div role="status" aria-label="Übergaben werden geladen">
            <ListPageRows composed>
              {Array.from({ length: LOADING_ROWS }, (_, index) => (
                <ListResultSkeleton
                  key={index}
                  status={<span className="h-5.5 w-24" />}
                  meta={
                    <>
                      <span className="h-4 w-full" />
                      <span className="h-4 w-full" />
                    </>
                  }
                />
              ))}
            </ListPageRows>
            <AccountingMonthsTable>
              <SkeletonRows columns={columns} rows={LOADING_ROWS} />
            </AccountingMonthsTable>
          </div>
        ),
      }}
      sections={<AccountingSettingsNote settings="Einstellungen" />}
    />
  );
}

// Keep room for two lines even when there is nothing outstanding. PageHeader reserves one on desktop.
export function AccountingSummary({ children }: { children: ReactNode }) {
  return <div className="min-h-10 md:min-h-0">{children}</div>;
}

function AccountingSummarySkeleton() {
  return (
    <AccountingSummary>
      <div className="flex h-5 items-center">
        <Skeleton className="h-3 w-48" />
      </div>
      <div className="flex h-5 items-center md:hidden">
        <Skeleton className="h-3 w-24" />
      </div>
    </AccountingSummary>
  );
}

export function AccountingMonthsPageSkeleton() {
  return (
    <ListPageSkeleton {...ACCOUNTING_MONTHS_HEAD} summary={<AccountingSummarySkeleton />}>
      <AccountingMonthsSkeleton />
    </ListPageSkeleton>
  );
}
