import { hasPrepaymentSkonto } from '@/lib/invoices/prepayment-skonto';
import { draftActionOf, type InvoiceRelease } from '@/lib/invoices/release';
import { isInstalment, type InvoiceDetail } from '@/lib/invoices/types';
import { canAdminister } from '@/lib/org/can-administer';
import { InvoiceChainRows } from './invoice-chain';
import { DeductionsContent } from './invoice-deductions';
import { InvoiceEditor } from './invoice-editor-lazy';
import { InvoiceFormFrame } from './invoice-form-frame';
import { InvoiceDraftMenu, InvoiceFacts } from './invoice-header';
import { InstalmentsContent } from './invoice-instalments';
import { PrepaymentSkontoContent } from './invoice-prepayment-skonto';
import { InvoiceReleaseNotice, ReturnInvoiceButton } from './invoice-release';
import { InvoiceStatusBadge } from './invoice-status-badge';

/** An invoice before its issue: a draft with its fields, or one that waits for the Admin's release. */
export function InvoiceDraft({
  invoice,
  release,
  role,
  title,
}: {
  invoice: InvoiceDetail;
  release: InvoiceRelease;
  role: 'admin' | 'buero';
  title: string;
}) {
  const isAdmin = canAdminister(role);
  const waiting = release.submission !== null;
  return (
    <InvoiceFormFrame
      title={title}
      badges={<InvoiceStatusBadge status={invoice.status} submitted={waiting} />}
      actions={
        !waiting ? (
          <InvoiceDraftMenu invoice={invoice} />
        ) : (
          isAdmin && <ReturnInvoiceButton invoice={invoice} />
        )
      }
    >
      <InvoiceReleaseNotice release={release} isAdmin={isAdmin} />
      <InvoiceEditor
        invoice={invoice}
        action={draftActionOf(role, release)}
        facts={<InvoiceFacts invoice={invoice} />}
        settlement={[
          ...(hasPrepaymentSkonto(invoice)
            ? [
                {
                  title: 'Skonto für Anzahlung',
                  fields: <PrepaymentSkontoContent invoice={invoice} editable={!waiting} />,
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
