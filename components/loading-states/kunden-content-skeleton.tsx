'use client';

import { CustomerResults, ClientsTableSkeleton } from '@/components/kunden/clients-table-frame';

export function KundenContentSkeleton() {
  return (
    <CustomerResults
      tabs={{ loading: true }}
      search={{ loading: true }}
      results={{ kind: 'loading', skeleton: <ClientsTableSkeleton /> }}
    />
  );
}
