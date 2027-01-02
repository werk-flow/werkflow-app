import { hasPrepaymentSkonto } from '@/lib/invoices/prepayment-skonto';
import type { InvoiceRelease } from '@/lib/invoices/release';
import { isInstalment, type InvoiceDetail } from '@/lib/invoices/types';
import { InvoiceChainRows } from './invoice-chain';
import { DeductionsContent } from './invoice-deductions';
import { InvoiceEditor } from './invoice-editor-lazy';
import { InvoiceFormFrame } from './invoice-form-frame';
import { InvoiceDraftMenu, InvoiceFacts } from './invoice-header';
import { InstalmentsContent } from './invoice-instalments';
import { PrepaymentSkontoContent } from './invoice-prepayment-skonto';
import { InvoiceReturnNotice } from './invoice-release';
import { InvoiceStatusBadge } from './invoice-status-badge';

/** A draft with its fields. One that waits for the Admin's release is a record (invoice-waiting.tsx). */
export function InvoiceDraft({
  invoice,
  returned,
  submits,
  title,
}: {
  invoice: InvoiceDetail;
  returned: InvoiceRelease['returned'];
  /** Büro's draft while invoices need a release: it is submitted, not issued. */
  submits: boolean;
  title: string;
}) {
  return (
    <InvoiceFormFrame
      title={title}
      badges={<InvoiceStatusBadge status={invoice.status} />}
      actions={<InvoiceDraftMenu invoice={invoice} />}
    >
      <InvoiceReturnNotice returned={returned} />
      <InvoiceEditor
        invoice={invoice}
        submits={submits}
        facts={<InvoiceFacts invoice={invoice} />}
        settlement={[
          ...(hasPrepaymentSkonto(invoice)
            ? [
                {
                  title: 'Skonto für Anzahlung',
                  fields: <PrepaymentSkontoContent invoice={invoice} editable />,
                },
              ]
            : []),
          ...(invoice.kind === 'schlussrechnung'
            ? [{ title: 'Abzüge', fields: <DeductionsContent invoice={invoice} /> }]
            : []),
        ]}
        related={[
          ...(isInstalment(invoice.kind)
            ? [{ title: 'Anzahlungen und Abschläge', fields: <InstalmentsContent invoice={invoice} /> }]
            : []),
          ...(invoice.chain.length > 1
            ? [{ title: 'Storno und Korrektur', fields: <InvoiceChainRows invoice={invoice} /> }]
            : []),
        ]}
      />
    </InvoiceFormFrame>
  );
}
