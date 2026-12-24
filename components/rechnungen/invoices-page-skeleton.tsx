'use client';

import { useOrganization } from '@/components/organization/organization-context';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { canAdminister } from '@/lib/org/can-administer';
import {
  INVOICE_PRIMARY,
  InvoiceResults,
  InvoiceRowsSkeleton,
  WaitingInvoicesSkeleton,
} from './invoices-columns';

export function InvoicesListSkeleton({ isAdmin }: { isAdmin: boolean }) {
  return (
    <InvoiceResults
      figures={isAdmin ? <WaitingInvoicesSkeleton /> : null}
      tabs={{ loading: true }}
      search={{ loading: true }}
      results={{ kind: 'loading', skeleton: <InvoiceRowsSkeleton /> }}
    />
  );
}

export function InvoicesPageSkeleton() {
  const { activeOrg } = useOrganization();
  return (
    <ListPageSkeleton title="Rechnungen" summary={null} primary={INVOICE_PRIMARY}>
      <InvoicesListSkeleton isAdmin={activeOrg !== null && canAdminister(activeOrg.role)} />
    </ListPageSkeleton>
  );
}
