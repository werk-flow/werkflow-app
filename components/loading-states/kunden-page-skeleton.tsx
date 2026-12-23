'use client';

import { CUSTOMER_PRIMARY } from '@/components/kunden/clients-table-frame';
import { KundenContentSkeleton } from '@/components/loading-states/kunden-content-skeleton';
import { ListPage } from '@/components/shared/list-page';

export function KundenPageSkeleton() {
  return (
    <ListPage title="Kunden" primary={{ ...CUSTOMER_PRIMARY, kind: 'loading' }} summary={null}>
      <KundenContentSkeleton />
    </ListPage>
  );
}
