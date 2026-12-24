'use client';

import { Ban, PackagePlus } from 'lucide-react';

import { PURCHASE_ORDER_LINE_COLUMNS } from '@/components/inventar/order-columns';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { Section } from '@/components/shared/section';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonTable } from '@/components/ui/skeleton-table';
import { PURCHASE_ORDERS_CRUMB } from '@/lib/inventory/orders-crumb';

const LOADING_LINES = [0, 1];

/** The lines: rows on a phone, the table's own columns from the tablet on. */
function PurchaseOrderLinesSkeleton() {
  return (
    <>
      <div className="divide-y md:hidden">
        {LOADING_LINES.map((line) => (
          <ListRow key={line} skeleton variant="record">
            <div className="flex h-5 items-center">
              <Skeleton className="h-3.5 w-3/4" />
            </div>
            <div className="mt-0.5 space-y-2 py-1">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </ListRow>
        ))}
      </div>
      <div className="hidden md:block">
        <SkeletonTable
          columns={PURCHASE_ORDER_LINE_COLUMNS}
          rows={LOADING_LINES.length}
          className="rounded-none border-0"
        />
      </div>
    </>
  );
}

function TargetPlaceholder() {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className="h-3.5 w-3/4" />
    </div>
  );
}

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
          detail: true,
          secondary: [{ label: 'Stornieren', icon: Ban }],
        },
        main: [
          {
            id: 'positionen',
            title: 'Positionen',
            count: null,
            state: { kind: 'loading', skeleton: <PurchaseOrderLinesSkeleton /> },
          },
        ],
        facts: [
          { id: 'grosshaendler', title: 'Großhändler', state: { kind: 'loading' } },
          { id: 'bestellnummer', title: 'Bestellnummer', state: { kind: 'loading' } },
          // An order goes to a job, a project or a Lager, so a bar stands for the word too.
          {
            id: 'ziel',
            region: (
              <Section
                density="fact"
                title="Lieferziel"
                state={{ kind: 'loading', skeleton: <TargetPlaceholder /> }}
              />
            ),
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
