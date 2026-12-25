import { ClipboardCheck, Trash2 } from 'lucide-react';

import { LoadingField, LoadingQuantityRow } from '@/components/loading-states/loading-field';
import { FormPair } from '@/components/shared/form-pair';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordBody } from '@/components/shared/record-rows';
import { STOCK_COUNT_CRUMB } from '@/lib/inventory/stock-count-crumb';

const LOADING_LINES = [0, 1, 2, 3, 4, 5];

/** The two searches and one row per article with its count field. */
function CountEntrySkeleton() {
  return (
    <RecordBody
      lead={
        <FormPair>
          <LoadingField label="Artikel in der Zählung suchen" />
          <LoadingField label="Artikel hinzufügen" />
        </FormPair>
      }
    >
      <div className="divide-y">
        {LOADING_LINES.map((line) => (
          <LoadingQuantityRow key={line} />
        ))}
      </div>
    </RecordBody>
  );
}

/** A count while it loads, as an open one stands that is being counted. */
export function StockCountPageSkeleton() {
  return (
    <RecordPageFrame
      variant="standard"
      back={STOCK_COUNT_CRUMB}
      number="Zählung"
      state={{
        kind: 'loading',
        titleLines: 1,
        badges: true,
        customer: true,
        next: {
          action: { label: 'Differenzen prüfen', icon: ClipboardCheck },
          detail: true,
          secondary: [{ label: 'Zählung verwerfen', icon: Trash2 }],
          docked: true,
        },
        main: [
          {
            id: 'artikel',
            title: 'Artikel',
            count: null,
            state: { kind: 'loading', skeleton: <CountEntrySkeleton /> },
          },
        ],
        facts: [{ id: 'typ', title: 'Typ', state: { kind: 'loading' } }],
      }}
    />
  );
}
