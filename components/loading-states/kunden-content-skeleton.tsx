'use client';

import { CustomerResults, ClientsTableSkeleton } from '@/components/kunden/clients-table-frame';
import { ListPreviewSkeleton } from '@/components/shared/list-rows';

export function KundenContentSkeleton() {
  return (
    <CustomerResults
      tabs={{ loading: true }}
      search={{ loading: true }}
      results={{ kind: 'loading', skeleton: <ClientsTableSkeleton /> }}
      detail={<ListPreviewSkeleton />}
    />
  );
}
