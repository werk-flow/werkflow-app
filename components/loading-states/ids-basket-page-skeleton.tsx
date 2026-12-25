import { ListChecks, Trash2 } from 'lucide-react';

import { TAKE_OVER_DETAIL } from '@/components/inventar/ids-basket-step';
import { LoadingField } from '@/components/loading-states/loading-field';
import { FormPair } from '@/components/shared/form-pair';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { Section } from '@/components/shared/section';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { PURCHASE_ORDERS_CRUMB } from '@/lib/inventory/orders-crumb';

const LOADING_POSITIONS = [1, 2];

/** What the shop sent for each line, and the fields that decide about it. */
function BasketLinesSkeleton() {
  return (
    <div className="divide-y" inert>
      {LOADING_POSITIONS.map((position) => (
        <ListRow key={position} skeleton variant="record" className="space-y-3 py-3">
          <div className="min-w-0 space-y-1">
            <div className="flex h-5 items-center">
              <Skeleton className="h-3.5 w-3/4" />
            </div>
            <div className="flex h-4 items-center">
              <Skeleton className="h-3 w-1/3" />
            </div>
            <div className="flex h-4 items-center">
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <FormPair>
            <LoadingField label={`Übernahme von Position ${position}`} />
            <LoadingField label={`Artikel für Position ${position}`} />
          </FormPair>
        </ListRow>
      ))}
    </div>
  );
}

/** A basket while it loads, as a received one stands that waits for the office. */
export function IdsBasketPageSkeleton() {
  return (
    <RecordPageFrame
      variant="standard"
      back={PURCHASE_ORDERS_CRUMB}
      number="Warenkorb"
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        next: {
          action: { label: 'Bestellung übernehmen', icon: ListChecks },
          detail: TAKE_OVER_DETAIL,
          secondary: [{ label: 'Verwerfen', icon: Trash2 }],
          docked: true,
        },
        main: [
          {
            id: 'positionen',
            title: 'Positionen',
            count: null,
            state: { kind: 'loading', skeleton: <BasketLinesSkeleton /> },
          },
        ],
        facts: [
          { id: 'grosshaendler', title: 'Großhändler', state: { kind: 'loading' } },
          // A basket goes to a job, a project or a Lager, so a bar stands for the word too.
          { id: 'ziel', region: <Section density="fact" title="Lager" state={{ kind: 'loading' }} /> },
          { id: 'bestellnummer', title: 'Bestellnummer', state: { kind: 'loading' } },
          { id: 'kommission', title: 'Kommission', state: { kind: 'loading' } },
          { id: 'empfangen', title: 'Empfangen', state: { kind: 'loading' } },
        ],
      }}
    />
  );
}
