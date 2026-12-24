import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import type { InvoiceRelease } from '@/lib/invoices/release';
import { INVOICES_CRUMB, type InvoiceDetail } from '@/lib/invoices/types';
import { InvoiceChain } from './invoice-chain';
import { InvoiceDeductions } from './invoice-deductions';
import { InvoiceEditor } from './invoice-editor-lazy';
import { DeleteInvoiceDraftButton, InvoiceFacts } from './invoice-header';
import { InvoiceInstalments } from './invoice-instalments';
import { InvoicePrepaymentSkonto } from './invoice-prepayment-skonto';
import { InvoiceReturnNotice } from './invoice-release';
import { InvoiceStatusBadge } from './invoice-status-badge';

/** A draft with its fields. `submits` as in the editor. */
export function InvoiceDraft({
  invoice,
  returned,
  submits,
  title,
}: {
  invoice: InvoiceDetail;
  returned: InvoiceRelease['returned'];
  submits: boolean;
  title: string;
}) {
  return (
    <PageShell>
      <PageHeader
        title={title}
        badges={<InvoiceStatusBadge status={invoice.status} />}
        breadcrumbs={[INVOICES_CRUMB]}
        actions={<DeleteInvoiceDraftButton invoice={invoice} />}
      />
      <PageBody>
        <div className="space-y-8">
          <InvoiceReturnNotice returned={returned} />
          <InvoiceChain invoice={invoice} />
          <InvoiceFacts invoice={invoice} />
          <InvoiceInstalments invoice={invoice} />
          <InvoiceEditor key={invoice.id} invoice={invoice} submits={submits} />
          <InvoicePrepaymentSkonto invoice={invoice} />
          <InvoiceDeductions invoice={invoice} />
        </div>
      </PageBody>
    </PageShell>
  );
}
