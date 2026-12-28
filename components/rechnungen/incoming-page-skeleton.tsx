'use client';
import { useSearchParams } from 'next/navigation';
import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { incomingQuery } from '@/lib/incoming-invoices/list';
import { INCOMING_HEAD } from './invoice-area';
import { incomingSearch, IncomingRowsSkeleton, statusFilter } from './incoming-parts';

export function IncomingPageSkeleton() {
  const { status } = incomingQuery(Object.fromEntries(useSearchParams()));
  const filter = statusFilter(status);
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
        phoneFilter={<ListFilterSheetSkeleton count={filter.opensNarrowed ? 1 : 0} />}
        filters={<ListFiltersSkeleton filters={[filter]} />}
        results={{ kind: 'loading', skeleton: <IncomingRowsSkeleton /> }}
      />
    </ListPageSkeleton>
  );
}
