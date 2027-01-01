import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { IncomingRecord } from '@/components/rechnungen/incoming/record';
import { IncomingRecordSkeleton } from '@/components/rechnungen/incoming/record-skeleton';
import { readInvoiceComparison } from '@/lib/incoming-invoices/comparison-server';
import { readIncomingRecord } from '@/lib/incoming-invoices/record-read';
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
  const compare = values?.kind === 'invoice' && values.lines.length > 0;
  return (
    <IncomingRecord
      key={membership.orgId + invoiceId}
      organizationId={membership.orgId}
      invoiceId={invoiceId}
      read={
        compare && read && read !== 'missing'
          ? { ...read, comparison: readInvoiceComparison(read.record.id) }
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
