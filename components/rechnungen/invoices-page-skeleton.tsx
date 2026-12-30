'use client';

import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { INVOICE_AREA_NAV } from './invoice-area';
import { INVOICE_REFRESH, INVOICE_PRIMARY, InvoicesListSkeleton } from './invoices-columns';

// The page takes its fallback from here, so the browser renders it and the response stays small.
export { InvoicesListSkeleton } from './invoices-columns';

export function InvoicesPageSkeleton() {
  return (
    <ListPageSkeleton
      title="Rechnungen"
      nav={INVOICE_AREA_NAV}
      phoneRefresh={INVOICE_REFRESH}
      summary={null}
      primary={INVOICE_PRIMARY}
    >
      <InvoicesListSkeleton />
    </ListPageSkeleton>
  );
}
