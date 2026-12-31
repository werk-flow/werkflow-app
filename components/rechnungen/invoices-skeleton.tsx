'use client';

import { Euro, Phone, FileCheck2, FilePenLine, Mail, Stamp } from 'lucide-react';

import { PaymentRow } from './invoice-payment-row';
import { DeliveryRowSkeleton } from '@/components/delivery/delivery-row-skeleton';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { INVOICES_CRUMB } from '@/lib/invoices/types';
import { InvoicePositionsSkeleton } from './invoice-positions-skeleton';

export const LOADING_TERMS = ['Leistung', 'Zahlungsziel', 'Bestell-Nr.', 'Referenz'].map((label) => ({
  label,
  value: '',
}));

export const LOADING_FACTS = [
  { id: 'kunde', title: 'Kunde', state: { kind: 'loading' } },
  { id: 'empfaenger', title: 'Rechnungsempfänger', state: { kind: 'loading' } },
  { id: 'abrechnen-fuer', title: 'Abrechnen für', state: { kind: 'loading' } },
] as const;
export const LOADING_POSITIONS = {
  id: 'positionen',
  title: 'Positionen',
  count: null,
  state: { kind: 'loading', skeleton: <InvoicePositionsSkeleton /> },
} as const;
export const LOADING_TEXTS = [{ id: 'texte', title: 'Texte', state: { kind: 'loading' } }] as const;

const amounts = ['Brutto', 'Bezahlt', 'Offen', 'Fällig am', 'Skonto'].map((label) => ({ label, value: '' }));
export function PaymentFactsSkeleton() {
  return (
    <>
      <Section
        density="fact"
        title="Leistung und Zahlung"
        state={{ kind: 'loading', skeleton: <MetadataFacts loading fields={LOADING_TERMS} /> }}
      />
      <Section
        density="fact"
        title="Betrag"
        state={{ kind: 'loading', skeleton: <MetadataFacts loading fields={amounts} /> }}
      />
    </>
  );
}
export function PaymentSectionSkeleton() {
  return (
    <Section
      title="Zahlungen"
      count={null}
      state={{
        kind: 'loading',
        skeleton: (
          <ul className="divide-y">
            <PaymentRow loading />
          </ul>
        ),
      }}
    />
  );
}

/** „Versand“ while its deliveries load: the heading, room for the two ways to send, and one row. */
export function InvoiceDeliverySkeleton() {
  return (
    <Section
      title="Versand"
      count={null}
      actions={[
        { label: 'Als manuell versendet markieren', icon: Stamp, outline: true, loading: true },
        { label: 'Per E-Mail senden', icon: Mail, outline: true, loading: true },
      ]}
      state={{
        kind: 'ready',
        content: <DeliveryRowSkeleton />,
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
        quick: [
          { label: 'Original öffnen', icon: FileCheck2 },
          { label: 'Anrufen', icon: Phone },
        ],
        next: { action: { label: 'Zahlung erfassen', icon: Euro }, detail: true },
        main: [
          { id: 'versand', region: <InvoiceDeliverySkeleton /> },
          { id: 'zahlungen', region: <PaymentSectionSkeleton /> },
          LOADING_POSITIONS,
        ],
        side: {
          afterMain: LOADING_TEXTS,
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
          ...LOADING_FACTS,
          { id: 'telefon', title: 'Telefon', state: { kind: 'loading' } },
          { id: 'zahlung', region: <PaymentFactsSkeleton /> },
        ],
      }}
    />
  );
}
