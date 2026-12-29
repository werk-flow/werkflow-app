import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { draftActionOf, type InvoiceRelease } from '@/lib/invoices/release';
import { INVOICES_CRUMB, type InvoiceDetail } from '@/lib/invoices/types';
import { canAdminister } from '@/lib/org/can-administer';
import { InvoiceChain } from './invoice-chain';
import { InvoiceDeductions } from './invoice-deductions';
import { InvoiceEditor } from './invoice-editor-lazy';
import { DeleteInvoiceDraftButton, InvoiceFacts } from './invoice-header';
import { InvoiceInstalments } from './invoice-instalments';
import { InvoicePrepaymentSkonto } from './invoice-prepayment-skonto';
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
  return (
    <RecordPageFrame
      variant="standard"
      back={INVOICES_CRUMB}
      fallback={title}
      tools={
        !release.submission ? (
          <DeleteInvoiceDraftButton invoice={invoice} />
        ) : isAdmin ? (
          <ReturnInvoiceButton invoice={invoice} />
        ) : null
      }
      state={{
        kind: 'ready',
        title,
        badges: <InvoiceStatusBadge status={invoice.status} submitted={release.submission !== null} />,
        main: [
          {
            id: 'entwurf',
            region: (
              <div className="space-y-8">
                <InvoiceReleaseNotice release={release} isAdmin={isAdmin} />
                <InvoiceChain invoice={invoice} />
                <InvoiceFacts invoice={invoice} />
                <InvoiceInstalments invoice={invoice} />
                <InvoiceEditor invoice={invoice} action={draftActionOf(role, release)} />
                <InvoicePrepaymentSkonto invoice={invoice} editable={release.submission === null} />
                <InvoiceDeductions invoice={invoice} />
              </div>
            ),
          },
        ],
      }}
    />
  );
}
