import { ClipboardCheck, Trash2 } from 'lucide-react';

import { FormPair } from '@/components/shared/form-pair';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { STOCK_COUNT_CRUMB } from '@/lib/inventory/stock-count-crumb';

const LOADING_LINES = [0, 1, 2, 3, 4, 5];

/** A labelled field, drawn without the form parts: they are client code this page would load before the count. */
function LoadingField({ label }: { label: string }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-action leading-normal font-medium">{label}</p>
      <Skeleton className="h-11 md:h-9" />
    </div>
  );
}

/** The two searches and one row per article with its count field. */
function CountEntrySkeleton() {
  return (
    <div className="space-y-3" inert>
      <FormPair>
        <LoadingField label="Artikel in der Zählung suchen" />
        <LoadingField label="Artikel hinzufügen" />
      </FormPair>
      <div className="divide-y">
        {LOADING_LINES.map((line) => (
          <ListRow
            key={line}
            skeleton
            variant="record"
            className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4"
          >
            <div className="min-w-0 sm:flex-1">
              <div className="flex h-5 items-center">
                <Skeleton className="h-3.5 w-3/4" />
              </div>
              <div className="flex h-4 items-center">
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
            <div className="w-full sm:w-60">
              <Skeleton className="h-11 md:h-9" />
            </div>
          </ListRow>
        ))}
      </div>
    </div>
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
        facts: [
          { id: 'typ', title: 'Typ', state: { kind: 'loading' } },
          { id: 'gezaehlt', title: 'Gezählt', state: { kind: 'loading' } },
        ],
      }}
    />
  );
}
