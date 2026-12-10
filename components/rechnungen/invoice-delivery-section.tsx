import { SectionTitle } from '@/components/shared/section-title';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { readDocumentDeliveries } from '@/lib/delivery/reads';
import { readInvoiceRecipientDelivery } from '@/lib/invoices/delivery-defaults';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { InvoiceDeliveries } from './invoice-delivery';

/**
 * „Versand“ of an issued invoice whose original is filed, or of a cancelled
 * invoice: its deliveries and the preferred send button. The proposal is read
 * when the office opens it.
 */
export async function InvoiceDeliverySection({
  caller,
  invoice,
}: {
  caller: Pick<ActionContext, 'userId' | 'orgId' | 'isManagerOrAbove'>;
  invoice: InvoiceDetail;
}) {
  const canSend = caller.isManagerOrAbove && invoice.status === 'ausgestellt';
  const [list, delivery] = await Promise.all([
    readDocumentDeliveries(caller.orgId, { kind: 'invoice', id: invoice.id }).catch((error: unknown) => {
      logError('rechnung.versand_read_failed', error);
      return null;
    }),
    canSend
      ? readInvoiceRecipientDelivery(caller.orgId, invoice.recipient.id).catch((error: unknown) => {
          logError('rechnung.versand_vorschlag_read_failed', error);
          return null;
        })
      : null,
  ]);
  if (!list) {
    return (
      <section aria-labelledby="invoice-delivery-title" className="space-y-3">
        <SectionTitle as="h2" id="invoice-delivery-title">
          Versand
        </SectionTitle>
        <RegionLoadError title="Der Versand konnte nicht geladen werden">
          Die Versendungen dieser Rechnung sind gerade nicht erreichbar. Versuche es in einem Moment erneut.
        </RegionLoadError>
      </section>
    );
  }
  const preferredChannel = delivery?.invoice_delivery === 'post' ? 'post' : 'email';
  return (
    <InvoiceDeliveries
      invoiceId={invoice.id}
      invoiceNumber={invoice.invoiceNumber ?? ''}
      list={list}
      sendMode={canSend ? preferredChannel : null}
    />
  );
}
