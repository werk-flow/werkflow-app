'use client';
import { useSearchParams } from 'next/navigation';
import { ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { incomingQuery } from '@/lib/incoming-invoices/list';
import { INCOMING_HEAD } from './invoice-area';
import { incomingSearch, IncomingRowsSkeleton, statusFilter } from './incoming-parts';

export function IncomingPageSkeleton() {
  const { status } = incomingQuery(Object.fromEntries(useSearchParams()));
  const filters = [{ ...statusFilter(status), fields: () => null }];
  return (
    <ListPageSkeleton
      title={INCOMING_HEAD.title}
      nav={INCOMING_HEAD.nav}
      phoneRefresh={INCOMING_HEAD.phoneRefresh}
      primary={INCOMING_HEAD.primary}
      summary={null}
    >
      <ListContentFrame
        search={{ ...incomingSearch, loading: true }}
        phoneFilter={<ListFilterSheet loading filters={filters} />}
        filters={<ListFilters loading filters={filters} />}
        results={{ kind: 'loading', skeleton: <IncomingRowsSkeleton /> }}
      />
    </ListPageSkeleton>
  );
}
