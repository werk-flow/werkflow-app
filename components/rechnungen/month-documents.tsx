import { useState } from 'react';
import { ListResultRow } from '@/components/shared/list-rows';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import type { MonthPreview } from '@/lib/accounting/month-preview';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { INVOICE_KIND_LABELS } from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';
import { CONTROL_LABELS } from './month-skeleton';

export function MonthControls({ preview }: { preview: MonthPreview }) {
  const totals = preview.totals.customer_invoice;
  if (!totals) return null;
  const values = [
    String(totals.documents),
    String(totals.bookings),
    formatEuroCents(totals.debit_cents),
    formatEuroCents(totals.credit_cents),
    formatEuroCents(preview.sum_cents),
  ];
  return <MetadataFacts fields={CONTROL_LABELS.map((label, i) => ({ label, value: values[i] ?? '' }))} />;
}

export function MonthDocuments({ documents }: { documents: MonthPreview['documents'] }) {
  const [all, setAll] = useState(false);
  const shown = all ? documents : documents.slice(0, 5);
  return (
    <>
      {shown.map((doc) => (
        <ListResultRow
          key={doc.key}
          title={doc.document_number || 'Rechnungsnummer fehlt'}
          status={
            <strong className="tabular-nums">
              {doc.sum_cents === null ? '—' : formatEuroCents(doc.sum_cents)}
            </strong>
          }
          meta={
            <>
              <span>{doc.partner.name}</span>
              <span>
                {doc.is_reversal ? 'Storno' : doc.invoice_kind && INVOICE_KIND_LABELS[doc.invoice_kind]}
              </span>
              <span>{formatGermanDate(doc.document_date, { empty: '—' })}</span>
              {doc.directions.map((direction, i) =>
                direction.endsWith(' fehlt') ? (
                  <Marker key={i} name="review" secondary>
                    {direction}
                  </Marker>
                ) : (
                  <span key={i}>{direction}</span>
                ),
              )}
            </>
          }
        />
      ))}
      {shown.length < documents.length && (
        <Button type="button" variant="ghost" onClick={() => setAll(true)}>
          Alle {documents.length} Belege anzeigen
        </Button>
      )}
    </>
  );
}
