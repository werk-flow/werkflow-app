'use client';

import { useOrganization } from '@/components/organization/organization-context';
import { canAdminister } from '@/lib/org/can-administer';
import { ListPage, ListPageRows } from '@/components/shared/list-page';
import { ListResultRow } from '@/components/shared/list-rows';
import { Skeleton } from '@/components/ui/skeleton';
import { ColumnsTableHeader, SkeletonRows } from '@/components/ui/skeleton-table';
import { Table, TableBody } from '@/components/ui/table';
import { INVOICE_COLUMNS, INVOICE_PRIMARY, InvoiceResults } from './invoices-columns';

export function InvoicesListSkeleton({ isAdmin }: { isAdmin: boolean }) {
  return (
    <InvoiceResults
      {...(isAdmin && {
        figures: (
          <Skeleton className="rounded-lg py-3">
            <div className="h-5" />
            <div className="h-5 sm:hidden" />
          </Skeleton>
        ),
      })}
      tabs={{ loading: true }}
      search={{ loading: true }}
      results={{
        kind: 'loading',
        skeleton: (
          <div role="status" aria-label="Rechnungen werden geladen">
            <ListPageRows composed>
              {Array.from({ length: 8 }, (_, index) => (
                <ListResultRow
                  key={index}
                  loading
                  title=""
                  status={<span className="h-5 w-16" />}
                  meta={<span className="h-4" />}
                />
              ))}
            </ListPageRows>
            <div className="hidden md:block">
              <Table list>
                <ColumnsTableHeader columns={INVOICE_COLUMNS} />
                <TableBody>
                  <SkeletonRows columns={INVOICE_COLUMNS} interactive />
                </TableBody>
              </Table>
            </div>
          </div>
        ),
      }}
    />
  );
}

export function InvoicesPageSkeleton() {
  const { activeOrg } = useOrganization();
  return (
    <ListPage title="Rechnungen" summary={null} primary={{ ...INVOICE_PRIMARY, kind: 'loading' }}>
      <InvoicesListSkeleton isAdmin={activeOrg !== null && canAdminister(activeOrg.role)} />
    </ListPage>
  );
}
