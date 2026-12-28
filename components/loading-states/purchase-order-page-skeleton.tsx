'use client';

import { Ban, PackagePlus } from 'lucide-react';

import { ORDER_LINE_HEADERS, ORDER_LINES_LABEL } from '@/components/inventar/order-columns';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordTable } from '@/components/shared/record-table';
import { Section } from '@/components/shared/section';
import { PURCHASE_ORDERS_CRUMB, RECEIVE_TITLE } from '@/lib/inventory/orders-crumb';

const LOADING_DETAILS = ['Kommission', 'Angelegt'].map((label) => ({ label, value: '' }));

/** An order while it loads, as an open one stands that waits for its goods. */
export function PurchaseOrderPageSkeleton() {
  return (
    <RecordPageFrame
      variant="standard"
      back={PURCHASE_ORDERS_CRUMB}
      number="Bestellung"
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        next: {
          action: { label: 'Wareneingang buchen', icon: PackagePlus },
          title: RECEIVE_TITLE,
          detail: '2 von 2 Positionen sind noch offen.',
          secondary: [{ label: 'Stornieren', icon: Ban }],
        },
        main: [
          {
            id: 'positionen',
            title: 'Positionen',
            count: null,
            state: {
              kind: 'loading',
              skeleton: <RecordTable loading label={ORDER_LINES_LABEL} headers={ORDER_LINE_HEADERS} />,
            },
          },
        ],
        facts: [
          { id: 'grosshaendler', title: 'Großhändler', state: { kind: 'loading' } },
          { id: 'bestellnummer', title: 'Bestellnummer', state: { kind: 'loading' } },
          // An order goes to a job, a project or a Lager, so a bar stands for the word too.
          {
            id: 'ziel',
            region: <Section density="fact" title="Lieferziel" state={{ kind: 'loading' }} />,
          },
        ],
        side: {
          afterFacts: [
            {
              id: 'angaben',
              title: 'Angaben zur Bestellung',
              state: { kind: 'loading', skeleton: <MetadataFacts loading fields={LOADING_DETAILS} /> },
            },
          ],
        },
      }}
    />
  );
}
