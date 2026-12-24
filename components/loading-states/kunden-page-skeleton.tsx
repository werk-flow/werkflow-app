'use client';

import { CUSTOMER_PRIMARY } from '@/components/kunden/clients-table-frame';
import { KundenContentSkeleton } from '@/components/loading-states/kunden-content-skeleton';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';

export function KundenPageSkeleton() {
  return (
    <ListPageSkeleton title="Kunden" primary={CUSTOMER_PRIMARY} summary={null}>
      <KundenContentSkeleton />
    </ListPageSkeleton>
  );
}
