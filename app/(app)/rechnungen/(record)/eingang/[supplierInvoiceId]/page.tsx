import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { IncomingRecord } from '@/components/rechnungen/incoming/record';
import { IncomingRecordSkeleton } from '@/components/rechnungen/incoming/record-skeleton';
import { readInvoiceComparison } from '@/lib/incoming-invoices/comparison-server';
import { invoiceCreditReads } from '@/lib/incoming-invoices/credit-reads';
import { readSupplierPayments } from '@/lib/incoming-invoices/payment-read';
import { readIncomingRecord } from '@/lib/incoming-invoices/record-read';
import { readInvoiceReversals } from '@/lib/incoming-invoices/reversal-read';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

export const metadata = { title: 'Eingangsrechnung' };
type Props = { params: Promise<{ supplierInvoiceId: string }> };

async function InvoiceDetailRead({ params }: Props) {
  const { user, membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const { supplierInvoiceId: invoiceId } = await params;
  const read = await readIncomingRecord(user.id, membership.orgId, invoiceId).catch((error: unknown) => {
    logError('incoming record read failed', error);
    return null;
  });
  const values = read && read !== 'missing' ? read.record.values : null;
  const compare = values?.kind === 'invoice' && (values.gross_cents ?? 0) >= 0 && values.lines.length > 0;
  return (
    <IncomingRecord
      key={membership.orgId + invoiceId}
      organizationId={membership.orgId}
      invoiceId={invoiceId}
      read={
        read && read !== 'missing'
          ? {
              ...read,
              ...(compare && { comparison: readInvoiceComparison(read.record.id) }),
              ...invoiceCreditReads(membership.orgId, read.record),
              ...(values && { reversals: readInvoiceReversals(read.record.id) }),
              ...(read.record.state === 'approved' && { payments: readSupplierPayments(read.record.id) }),
            }
          : read
      }
    />
  );
}

export default function IncomingInvoicePage(props: Props) {
  return (
    <Suspense fallback={<IncomingRecordSkeleton />}>
      <InvoiceDetailRead params={props.params} />
    </Suspense>
  );
}
