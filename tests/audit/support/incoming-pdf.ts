import { calculateInvoice } from '../../../lib/invoicing/calculate';
import { pdfCarrying } from '../../../lib/invoicing/fixtures/e-invoice-pdf';
import { STANDARD_RATE_INVOICE } from '../../../lib/invoicing/fixtures/reference-invoices';
import { toEn16931 } from '../../../lib/invoicing/to-en16931';

export const AUDIT_INCOMING_SUPPLIER = 'Haustechnik Sonnenberg und Partner GmbH';

export function incomingPdf(number: string, vatId = STANDARD_RATE_INVOICE.seller.vatId): Promise<Uint8Array> {
  const draft = STANDARD_RATE_INVOICE;
  const xml = toEn16931(
    calculateInvoice({
      ...draft,
      number,
      seller: { ...draft.seller, name: AUDIT_INCOMING_SUPPLIER, vatId },
      delivery: { kind: 'date', date: '2026-11-10' },
      paymentTerms: { ...draft.paymentTerms, discount: null },
      lines: draft.lines.slice(1, 2),
    }),
  );
  return pdfCarrying(xml, { zugferd: true });
}
