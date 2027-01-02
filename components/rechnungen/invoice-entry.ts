import { useRecordNavigation } from '@/components/shared/record-navigation';
import {
  INVOICE_KIND_LABELS,
  billsWorkChain,
  invoiceDraftTitle,
  type InvoiceListEntry,
} from '@/lib/invoices/types';

// How every list names and opens an invoice. Its own module, so the customer page loads no invoice table.

export const invoicePath = (entry: InvoiceListEntry) => `/rechnungen/${entry.id}`;

/** A draft has no number until it is issued. */
export function numberLabel(entry: InvoiceListEntry): string {
  return entry.invoiceNumber ?? 'Ohne Nummer';
}

/** „Storno zu RE-2026-001“ or „Korrektur zu RE-2026-001“; null for an invoice that refers to none. */
export function refersToLabel(entry: InvoiceListEntry): string | null {
  if (!entry.refersTo) return null;
  const number = entry.refersTo.invoiceNumber ?? 'Ohne Nummer';
  return `${entry.refersTo.kind === 'storno' ? 'Storno' : 'Korrektur'} zu ${number}`;
}

/** „Anzahlungsrechnung“, „Abschlagsrechnung“ or „Schlussrechnung“; null for a plain Rechnung. */
export function kindLabel(entry: InvoiceListEntry): string | null {
  return billsWorkChain(entry.kind) ? INVOICE_KIND_LABELS[entry.kind] : null;
}

/** An invoice without a number is a form, or a record of its own while it waits for its release. */
export function useInvoiceOpening() {
  const remember = useRecordNavigation();
  return ({ id, status, kind, submitted }: InvoiceListEntry) => {
    if (status === 'entwurf')
      remember?.(`/rechnungen/${id}`, invoiceDraftTitle(kind), submitted ? 'waiting' : 'form');
  };
}
