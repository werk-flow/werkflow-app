import { invoiceRefusalText } from '@/lib/incoming-invoices/write-refusals';
import { Field } from '@/components/ui/field';
import { Marker } from '@/components/ui/marker';
import { Textarea } from '@/components/ui/textarea';
import { TextLink } from '@/components/ui/text-link';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { reviewIncomingInvoice } from '@/lib/incoming-invoices/review-actions';
import { formatBerlinDateTime } from '@/lib/utils';

export type ReviewMatches = Extract<
  Awaited<ReturnType<typeof reviewIncomingInvoice>>,
  { knownInvoices: unknown }
>['knownInvoices'];
export function InvoiceDuplicateNotice(props: {
  matches: ReviewMatches;
  reason: string;
  change: (reason: string) => void;
  error: string | undefined;
  pending: boolean;
}) {
  const { matches, reason, change, error, pending } = props;
  return (
    <>
      <p>{invoiceRefusalText('supplier_invoice_duplicate')}</p>
      {matches.map((m) => (
        <div key={m.id}>
          <Marker name="review" wrap>
            {[
              m.supplierName,
              m.invoiceNumber,
              m.grossCents === null ? null : formatEuroCents(m.grossCents),
              formatBerlinDateTime(m.registeredAt),
            ]
              .filter(Boolean)
              .join(', ')}{' '}
            <TextLink href={incomingRecordHref(m.id)} target="_blank" rel="noopener noreferrer">
              Ansehen
            </TextLink>
          </Marker>
        </div>
      ))}
      <Field label="Grund" required htmlFor="reason" density="form" error={error}>
        <Textarea value={reason} disabled={pending} onChange={(event) => change(event.target.value)} />
      </Field>
    </>
  );
}
