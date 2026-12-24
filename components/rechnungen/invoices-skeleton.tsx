'use client';

import { FileCheck2, FilePenLine, Mail, Stamp } from 'lucide-react';

import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { StatusPill } from '@/components/ui/badge';
import { DELIVERY_STATE_LABELS } from '@/lib/delivery/delivery-types';
import { INVOICES_CRUMB } from '@/lib/invoices/types';
import { InvoicePositionsSkeleton } from './invoice-positions-skeleton';

const LOADING_TERMS = ['Leistung', 'Zahlungsziel'].map((label) => ({ label, value: '' }));

/** „Versand“ while its deliveries load: the heading, room for the two ways to send, and one row. */
export function InvoiceDeliverySkeleton() {
  return (
    <Section
      title="Versand"
      count={null}
      actions={[
        { label: 'Als manuell versendet markieren', icon: Stamp, variant: 'outline', loading: true },
        { label: 'Per E-Mail senden', icon: Mail, variant: 'outline', loading: true },
      ]}
      state={{
        kind: 'ready',
        content: (
          <RecordRow
            loading
            kind="dated"
            date=""
            time="12:00"
            title=""
            meta="E-Mail"
            status={
              <StatusPill domain="delivery" state="sent">
                {DELIVERY_STATE_LABELS.sent}
              </StatusPill>
            }
          />
        ),
      }}
    />
  );
}

/**
 * An invoice while it loads, as an issued one with its original and one send stands. A client component of
 * light parts: drawn on the server, it would outgrow the list's link preload and cost a request per row.
 */
export function InvoicePageSkeleton() {
  return (
    <RecordPageFrame
      variant="standard"
      back={INVOICES_CRUMB}
      fallback="Rechnung"
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        action: { label: 'Korrigieren', icon: FilePenLine },
        menu: true,
        quick: [{ label: 'Original öffnen', icon: FileCheck2 }],
        main: [
          { id: 'versand', region: <InvoiceDeliverySkeleton /> },
          {
            id: 'positionen',
            title: 'Positionen',
            count: null,
            state: { kind: 'loading', skeleton: <InvoicePositionsSkeleton /> },
          },
        ],
        side: {
          afterMain: [{ id: 'texte', title: 'Texte', state: { kind: 'loading' } }],
          afterFacts: [
            {
              id: 'original',
              title: 'Original',
              state: {
                kind: 'loading',
                skeleton: <RecordRow loading kind="file" icon="original" title="" meta="PDF" />,
              },
            },
          ],
        },
        facts: [
          { id: 'kunde', title: 'Kunde', state: { kind: 'loading' } },
          { id: 'empfaenger', title: 'Rechnungsempfänger', state: { kind: 'loading' } },
          { id: 'abrechnen-fuer', title: 'Abrechnen für', state: { kind: 'loading' } },
          {
            id: 'zahlung',
            title: 'Leistung und Zahlung',
            state: {
              kind: 'loading',
              skeleton: <MetadataFacts loading fields={LOADING_TERMS} />,
            },
          },
        ],
      }}
    />
  );
}
