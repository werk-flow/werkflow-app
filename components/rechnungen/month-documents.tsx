import { useState } from 'react';
import { ListResultRow } from '@/components/shared/list-rows';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import type { HandoverRead } from '@/lib/accounting/handover-read';
import type { MonthPreview } from '@/lib/accounting/month-preview';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { INVOICE_KIND_LABELS } from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';
import { CONTROL_LABELS } from './month-skeleton';

export function MonthControls({
  preview,
}: {
  preview: Pick<MonthPreview, 'totals'> | Pick<HandoverRead, 'controls'>;
}) {
  const totals = 'controls' in preview ? preview.controls : preview.totals.customer_invoice;
  if (!totals) return null;
  const values = [
    String(totals.documents),
    String(totals.bookings),
    formatScreenEuroCents(totals.debit_cents),
    formatScreenEuroCents(totals.credit_cents),
    formatScreenEuroCents(totals.open_change_cents),
  ];
  return <MetadataFacts fields={CONTROL_LABELS.map((label, i) => ({ label, value: values[i] ?? '' }))} />;
}

export function MonthDocuments({
  documents,
}: {
  documents: MonthPreview['documents'] | HandoverRead['documents'];
}) {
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
              {doc.sum_cents === null ? '—' : formatScreenEuroCents(doc.sum_cents)}
            </strong>
          }
          meta={
            <>
              <span>
                {'first_name' in doc.partner && doc.partner.first_name ? doc.partner.first_name + ' ' : null}
                {doc.partner.name}
              </span>
              {doc.is_reversal ? (
                <span>Storno</span>
              ) : (
                'invoice_kind' in doc &&
                doc.invoice_kind && <span>{INVOICE_KIND_LABELS[doc.invoice_kind]}</span>
              )}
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
