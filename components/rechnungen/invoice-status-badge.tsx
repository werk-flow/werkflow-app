import { StatusPill } from '@/components/ui/badge';
import { INVOICE_STATUS_LABELS, type InvoiceStatus } from '@/lib/invoices/types';

/** The status; a draft that waits for the Admin's release reads „Zur Freigabe“. */
export function InvoiceStatusBadge({
  status,
  submitted = false,
}: {
  status: InvoiceStatus;
  submitted?: boolean;
}) {
  if (status === 'entwurf' && submitted) {
    return (
      <StatusPill domain="invoice" state="submitted">
        {INVOICE_STATUS_LABELS.zur_freigabe}
      </StatusPill>
    );
  }
  return (
    <StatusPill domain="invoice" state={status}>
      {INVOICE_STATUS_LABELS[status]}
    </StatusPill>
  );
}
